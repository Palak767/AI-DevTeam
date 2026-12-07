
"""
Pytest Execution Engine for Member 3: Testing & Debugging Subsystem.

Responsible for safely executing Pytest test suites within the Docker Sandbox,
isolating workspaces, preventing sensitive file leakage, parsing execution results,
and mapping outcomes to the shared system state contracts.

Docker execution remains the default.
Local execution is an explicit temporary fallback for trusted code only.
"""

import fnmatch
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

from backend.schemas.state import AgentState, TestResult
from backend.testing_debugging.docker_sandbox import (
    DockerDaemonUnavailableError,
    DockerSandbox,
    DockerSandboxError,
    DockerSecurityViolationError,
)
from backend.testing_debugging.schemas import (
    DockerSandboxConfig,
    ExecutionResult,
    PytestExecutionDetails,
)


# Sensitive patterns that MUST NEVER be copied into the execution workspace
SENSITIVE_FILE_PATTERNS = [
    # Environment variables & secrets
    ".env*",
    "*.env",
    "*.secret",
    "*.secrets",
    "secrets.*",
    # Cryptographic keys and certificates
    "*.pem",
    "*.key",
    "*.pkcs12",
    "*.pfx",
    "id_rsa*",
    "id_ed25519*",
    "id_dsa*",
    # Credentials and tokens
    "*credential*",
    "*secret*",
    "*token*",
    "*auth*.json",
    # Version control metadata
    ".git",
    ".git/**",
    ".gitignore",
    ".gitattributes",
    ".gitmodules",
    # Virtual environments
    ".venv",
    ".venv/**",
    "venv",
    "venv/**",
    "env",
    "env/**",
    "virtualenv",
    "virtualenv/**",
    # Caches and bytecode
    "__pycache__",
    "__pycache__/**",
    "*.pyc",
    "*.pyo",
    "*.pyd",
    ".pytest_cache",
    ".pytest_cache/**",
    ".mypy_cache",
    ".mypy_cache/**",
    ".ruff_cache",
    ".ruff_cache/**",
    # IDE configurations
    ".idea",
    ".idea/**",
    ".vscode",
    ".vscode/**",
    # Dependency packages
    "node_modules",
    "node_modules/**",
]


class PytestOutputParser:
    """
    Robust parser for pytest console output streams.
    Extracts test counts, exit codes, and diagnostic summaries.
    """

    ANSI_REGEX = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")

    @classmethod
    def strip_ansi(cls, text: str) -> str:
        """Strip ANSI terminal escape sequences from output."""
        if not text:
            return ""
        return cls.ANSI_REGEX.sub("", text)

    @classmethod
    def parse(
        cls,
        stdout: str,
        stderr: str,
        exit_code: int,
        duration_seconds: float = 0.0,
        timed_out: bool = False,
    ) -> PytestExecutionDetails:
        """Parse pytest output into structured execution details."""

        clean_out = cls.strip_ansi(stdout or "")
        clean_err = cls.strip_ansi(stderr or "")
        raw_output = (
            f"{clean_out}\n{clean_err}".strip()
            if clean_err
            else clean_out.strip()
        )

        # 1. Handle execution timeout
        if timed_out or exit_code == 124:
            return PytestExecutionDetails(
                passed=False,
                total_tests=0,
                passed_tests=0,
                failed_tests=0,
                skipped_tests=0,
                error_count=0,
                exit_code=124,
                raw_output=raw_output,
                error_summary=(
                    f"Pytest execution timed out after "
                    f"{duration_seconds:.1f} seconds."
                ),
                duration_seconds=duration_seconds,
                timed_out=True,
            )

        # 2. Handle missing pytest
        missing_patterns = [
            "pytest: command not found",
            "pytest: not found",
            "No module named pytest",
            "executable file not found",
        ]

        if exit_code == 127 or any(
            pattern in raw_output for pattern in missing_patterns
        ):
            return PytestExecutionDetails(
                passed=False,
                total_tests=0,
                passed_tests=0,
                failed_tests=0,
                skipped_tests=0,
                error_count=1,
                exit_code=exit_code if exit_code != 0 else 127,
                raw_output=raw_output,
                error_summary=(
                    "Pytest is not installed or not available "
                    "in the execution environment."
                ),
                duration_seconds=duration_seconds,
                timed_out=False,
            )

        # 3. Handle no tests collected
        if (
            exit_code == 5
            or "collected 0 items" in clean_out
            or "no tests ran" in clean_out
        ):
            return PytestExecutionDetails(
                passed=False,
                total_tests=0,
                passed_tests=0,
                failed_tests=0,
                skipped_tests=0,
                error_count=0,
                exit_code=5,
                raw_output=raw_output,
                error_summary=(
                    "No tests were collected. Ensure test files follow "
                    "standard naming conventions (e.g. test_*.py)."
                ),
                duration_seconds=duration_seconds,
                timed_out=False,
            )

        # 4. Extract test counts
        passed_count = 0
        failed_count = 0
        skipped_count = 0
        error_count = 0
        collected_count = 0

        collected_match = re.search(
            r"collected\s+(\d+)\s+item",
            clean_out,
        )
        if collected_match:
            collected_count = int(collected_match.group(1))

        lines = [
            line.strip()
            for line in clean_out.splitlines()
            if line.strip()
        ]
        summary_found = False

        for line in reversed(lines[-15:]):
            if (
                ("passed" in line or "failed" in line
                 or "error" in line or "skipped" in line)
                and (
                    line.startswith("=")
                    or line.endswith("=")
                    or " in " in line
                )
            ):
                p_match = re.search(r"(\d+)\s+passed", line)
                f_match = re.search(r"(\d+)\s+failed", line)
                s_match = re.search(r"(\d+)\s+skipped", line)
                e_match = re.search(r"(\d+)\s+error", line)

                if p_match:
                    passed_count = int(p_match.group(1))
                if f_match:
                    failed_count = int(f_match.group(1))
                if s_match:
                    skipped_count = int(s_match.group(1))
                if e_match:
                    error_count = int(e_match.group(1))

                summary_found = True
                break

        # Fallback if summary line is missing
        if not summary_found:
            passed_matches = re.findall(
                r"::\w+\s+PASSED", clean_out
            )
            failed_matches = re.findall(
                r"::\w+\s+FAILED", clean_out
            )
            skipped_matches = re.findall(
                r"::\w+\s+SKIPPED", clean_out
            )
            error_matches = re.findall(
                r"::\w+\s+ERROR", clean_out
            )

            if (
                passed_matches
                or failed_matches
                or skipped_matches
                or error_matches
            ):
                passed_count = len(passed_matches)
                failed_count = len(failed_matches)
                skipped_count = len(skipped_matches)
                error_count = len(error_matches)
            else:
                p_all = re.findall(r"(\d+)\s+passed", clean_out)
                f_all = re.findall(r"(\d+)\s+failed", clean_out)
                s_all = re.findall(r"(\d+)\s+skipped", clean_out)
                e_all = re.findall(r"(\d+)\s+error", clean_out)

                if p_all:
                    passed_count = int(p_all[-1])
                if f_all:
                    failed_count = int(f_all[-1])
                if s_all:
                    skipped_count = int(s_all[-1])
                if e_all:
                    error_count = int(e_all[-1])

        total_tests = (
            passed_count
            + failed_count
            + skipped_count
            + error_count
        )

        if total_tests == 0 and collected_count > 0:
            total_tests = collected_count

        # 5. Handle collection errors
        is_collection_error = (
            exit_code == 2
            or "=== ERRORS ===" in clean_out
            or "ERROR collecting" in clean_out
        )

        if is_collection_error and error_count == 0:
            error_count = 1
            if total_tests == 0:
                total_tests = 1

        # 6. Determine overall success
        passed = (
            exit_code == 0
            and failed_count == 0
            and error_count == 0
            and total_tests > 0
        )

        # 7. Extract failure summary
        error_summary = None
        if not passed:
            error_summary = cls._extract_failure_summary(
                clean_out,
                clean_err,
                is_collection_error,
            )

        return PytestExecutionDetails(
            passed=passed,
            total_tests=total_tests,
            passed_tests=passed_count,
            failed_tests=failed_count,
            skipped_tests=skipped_count,
            error_count=error_count,
            exit_code=exit_code,
            raw_output=raw_output,
            error_summary=error_summary,
            duration_seconds=duration_seconds,
            timed_out=False,
        )

    @classmethod
    def _extract_failure_summary(
        cls,
        stdout: str,
        stderr: str,
        is_collection_error: bool,
    ) -> str:
        """Extract targeted diagnostic summary from output."""

        summary_lines: List[str] = []

        # Strategy A: Short test summary
        if "short test summary info" in stdout:
            parts = stdout.split("short test summary info")

            if len(parts) > 1:
                lines_after = parts[1].splitlines()
                content_lines = (
                    lines_after[1:]
                    if len(lines_after) > 1
                    else lines_after
                )

                for line in content_lines:
                    sline = line.strip()

                    if (
                        sline.startswith("=")
                        and (
                            "passed" in sline
                            or "failed" in sline
                            or " in " in sline
                        )
                    ):
                        break

                    if (
                        sline.startswith("FAILED")
                        or sline.startswith("ERROR")
                    ):
                        summary_lines.append(sline)

        # Strategy B: Failure or error sections
        if not summary_lines:
            target_markers = [
                "=== FAILURES ===",
                "=== ERRORS ===",
            ]

            for marker in target_markers:
                if marker in stdout:
                    section = stdout.split(marker)[1]

                    for line in section.splitlines()[:20]:
                        sline = line.strip()

                        if sline and not sline.startswith("="):
                            summary_lines.append(sline)

                        if len(summary_lines) >= 8:
                            break
                    break

        # Strategy C: Common Python errors
        if not summary_lines:
            combined = stdout + "\n" + stderr

            for line in combined.splitlines():
                if any(
                    token in line
                    for token in [
                        "SyntaxError:",
                        "ImportError:",
                        "ModuleNotFoundError:",
                        "AssertionError:",
                    ]
                ):
                    summary_lines.append(line.strip())

        # Strategy D: stderr fallback
        if not summary_lines and stderr.strip():
            summary_lines = [
                line.strip()
                for line in stderr.splitlines()
                if line.strip()
            ][:5]

        if not summary_lines:
            if is_collection_error:
                return (
                    "Pytest collection error occurred. "
                    "Test suite could not be loaded."
                )

            return "Pytest execution failed with non-zero exit code."

        return "\n".join(summary_lines[:8])[:2000]


class TestExecutor:
    """
    Executes Python test suites using Docker or an explicitly selected
    temporary local fallback.

    Docker is the default execution mode.
    Local mode is intended only for trusted, inspected code.
    """

    __test__ = False

    def __init__(
        self,
        sandbox: Optional[DockerSandbox] = None,
        sandbox_config: Optional[DockerSandboxConfig] = None,
        execution_mode: str = "docker",
    ) -> None:
        """
        Initialize the TestExecutor.

        execution_mode:
            "docker" - Secure container-based execution (default).
            "local"  - Temporary local execution for trusted code only.
        """

        if execution_mode not in ("docker", "local"):
            raise ValueError(
                "execution_mode must be either 'docker' or 'local'."
            )

        self.execution_mode = execution_mode

        if sandbox is not None:
            self.sandbox = sandbox
        else:
            self.sandbox = DockerSandbox(config=sandbox_config)

    @classmethod
    def is_sensitive(
        cls,
        rel_path: Union[str, Path],
        custom_patterns: Optional[List[str]] = None,
    ) -> bool:
        """Determine whether a path should be excluded."""

        path_str = str(rel_path).replace("\\", "/")
        path_obj = Path(path_str)
        name = path_obj.name.lower()
        patterns = custom_patterns or SENSITIVE_FILE_PATTERNS

        # Check directory components
        for part in path_obj.parts:
            part_lower = part.lower()

            if part_lower in [
                ".git",
                ".venv",
                "venv",
                "env",
                "virtualenv",
                "__pycache__",
                ".pytest_cache",
                ".mypy_cache",
                ".ruff_cache",
                ".idea",
                ".vscode",
                "node_modules",
            ]:
                return True

        # Check file name and path patterns
        for pattern in patterns:
            pat_lower = pattern.lower()

            if (
                fnmatch.fnmatch(name, pat_lower)
                or fnmatch.fnmatch(path_str.lower(), pat_lower)
            ):
                return True

        # Check sensitive keywords
        sensitive_keywords = [
            "api_key",
            "secret",
            "password",
            "credential",
            "auth_token",
        ]

        if any(keyword in name for keyword in sensitive_keywords):
            return True

        return False

    def validate_test_paths(
        self,
        workspace_path: Union[str, Path],
        test_file_paths: List[str],
    ) -> List[str]:
        """Validate that requested test paths stay inside the workspace."""

        resolved_workspace = Path(workspace_path).resolve()
        validated: List[str] = []

        for path_str in test_file_paths:
            if not path_str or not path_str.strip():
                raise ValueError("Test file path cannot be empty.")

            clean_path = path_str.strip()

            if any(
                char in clean_path
                for char in [";", "&", "|", "`", "$", "\n", "\r"]
            ):
                raise ValueError(
                    f"Invalid characters in test path: '{clean_path}'"
                )

            target_path = (
                resolved_workspace / clean_path
            ).resolve()

            try:
                rel_target = target_path.relative_to(
                    resolved_workspace
                )
            except ValueError as exc:
                raise DockerSecurityViolationError(
                    f"Security violation: Requested test path "
                    f"'{path_str}' escapes workspace boundary."
                ) from exc

            if target_path == resolved_workspace:
                raise DockerSecurityViolationError(
                    "Security violation: Test path cannot be the workspace root."
                )

            if not target_path.exists():
                raise FileNotFoundError(
                    f"Requested test file does not exist: '{clean_path}'"
                )

            validated.append(rel_target.as_posix())

        return validated

    def prepare_isolated_workspace(
        self,
        source_workspace: Union[str, Path],
        custom_excludes: Optional[List[str]] = None,
    ) -> Path:
        """
        Create a temporary staged workspace containing permitted files.

        Sensitive files and directories are excluded.
        """

        resolved_source = self.sandbox.validate_mount_security(
            source_workspace
        )

        temp_workspace = self.sandbox.create_isolated_workspace(
            prefix="pytest_ws_"
        )

        try:
            for root, dirs, files in os.walk(resolved_source):
                rel_dir = Path(root).relative_to(resolved_source)

                # Exclude sensitive directories
                dirs[:] = [
                    directory
                    for directory in dirs
                    if not self.is_sensitive(
                        rel_dir / directory,
                        custom_excludes,
                    )
                ]

                dest_dir = temp_workspace / rel_dir
                dest_dir.mkdir(parents=True, exist_ok=True)

                for file_name in files:
                    rel_file = rel_dir / file_name

                    if self.is_sensitive(
                        rel_file,
                        custom_excludes,
                    ):
                        continue

                    src_file = Path(root) / file_name
                    dst_file = dest_dir / file_name

                    try:
                        shutil.copy2(src_file, dst_file)
                    except Exception:
                        # Preserve the existing behavior of skipping
                        # files that cannot be copied.
                        pass

            return temp_workspace

        except Exception as exc:
            self.sandbox.cleanup_isolated_workspace(
                temp_workspace
            )

            raise DockerSandboxError(
                f"Failed to prepare isolated test workspace: {str(exc)}"
            ) from exc

    def _execute_local(
        self,
        workspace_path: Union[str, Path],
        test_file_paths: Optional[List[str]] = None,
        pytest_args: Optional[List[str]] = None,
        timeout: Optional[int] = None,
    ) -> PytestExecutionDetails:
        """
        TEMPORARY LOCAL FALLBACK.

        Runs pytest using the current Python interpreter in a staged
        temporary workspace.

        WARNING:
        This is NOT a security sandbox. It does not provide Docker's
        network, process, filesystem, or resource isolation.

        Use only with trusted, inspected code.
        """

        start_time = time.perf_counter()
        temp_workspace: Optional[Path] = None

        try:
            # Validate original project directory
            resolved_workspace = (
                self.sandbox.validate_mount_security(
                    workspace_path
                )
            )

            # Validate requested test files
            validated_paths: List[str] = []

            if test_file_paths:
                validated_paths = self.validate_test_paths(
                    resolved_workspace,
                    test_file_paths,
                )

            # Create staged temporary workspace
            temp_workspace = self.prepare_isolated_workspace(
                resolved_workspace
            )

            # Execute pytest using the active Python interpreter
            command = [
                sys.executable,
                "-m",
                "pytest",
            ]

            if pytest_args:
                command.extend(pytest_args)
            else:
                command.extend(["-v", "--tb=short"])

            if validated_paths:
                command.extend(validated_paths)

            effective_timeout = (
                timeout
                if timeout is not None
                else self.sandbox.config.timeout_seconds
            )

            result = subprocess.run(
                command,
                cwd=str(temp_workspace),
                capture_output=True,
                text=True,
                timeout=effective_timeout,
                check=False,
            )

            duration = time.perf_counter() - start_time

            return PytestOutputParser.parse(
                stdout=result.stdout,
                stderr=result.stderr,
                exit_code=result.returncode,
                duration_seconds=duration,
            )

        except subprocess.TimeoutExpired as exc:
            duration = time.perf_counter() - start_time

            stdout = exc.stdout or ""
            stderr = exc.stderr or ""

            if isinstance(stdout, bytes):
                stdout = stdout.decode(
                    "utf-8",
                    errors="replace",
                )

            if isinstance(stderr, bytes):
                stderr = stderr.decode(
                    "utf-8",
                    errors="replace",
                )

            return PytestOutputParser.parse(
                stdout=stdout,
                stderr=stderr,
                exit_code=124,
                duration_seconds=duration,
                timed_out=True,
            )

        except Exception as exc:
            duration = time.perf_counter() - start_time

            return PytestExecutionDetails(
                passed=False,
                total_tests=0,
                passed_tests=0,
                failed_tests=0,
                skipped_tests=0,
                error_count=1,
                exit_code=-1,
                raw_output=str(exc),
                error_summary=(
                    f"Local test execution error: {str(exc)}"
                ),
                duration_seconds=duration,
                timed_out=False,
            )

        finally:
            # Always clean up the staged workspace
            if temp_workspace is not None:
                self.sandbox.cleanup_isolated_workspace(
                    temp_workspace
                )

    def execute(
        self,
        workspace_path: Union[str, Path],
        test_file_paths: Optional[List[str]] = None,
        pytest_args: Optional[List[str]] = None,
        timeout: Optional[int] = None,
    ) -> PytestExecutionDetails:
        """
        Execute pytest in the selected execution environment.

        Docker remains the default.
        Local mode must be explicitly selected.
        """

        # Explicitly selected local fallback
        if self.execution_mode == "local":
            return self._execute_local(
                workspace_path=workspace_path,
                test_file_paths=test_file_paths,
                pytest_args=pytest_args,
                timeout=timeout,
            )

        # Existing Docker execution path
        if not self.sandbox.is_daemon_available():
            return PytestExecutionDetails(
                passed=False,
                total_tests=0,
                passed_tests=0,
                failed_tests=0,
                skipped_tests=0,
                error_count=1,
                exit_code=-1,
                raw_output=(
                    "Docker daemon is not running or unreachable."
                ),
                error_summary=(
                    "Docker daemon is not running or unreachable. "
                    "Cannot execute tests."
                ),
                duration_seconds=0.0,
                timed_out=False,
            )

        # Validate source workspace
        resolved_workspace = (
            self.sandbox.validate_mount_security(
                workspace_path
            )
        )

        # Validate requested test paths
        validated_paths: List[str] = []

        if test_file_paths:
            validated_paths = self.validate_test_paths(
                resolved_workspace,
                test_file_paths,
            )

        # Prepare staged workspace
        temp_workspace = self.prepare_isolated_workspace(
            resolved_workspace
        )

        # Construct pytest command
        command: List[str] = ["pytest"]

        if pytest_args:
            command.extend(pytest_args)
        else:
            command.extend(["-v", "--tb=short"])

        if validated_paths:
            command.extend(validated_paths)

        try:
            exec_result: ExecutionResult = (
                self.sandbox.execute_command(
                    command=command,
                    host_workspace_path=temp_workspace,
                    timeout=timeout,
                    raise_on_timeout=False,
                )
            )

            return PytestOutputParser.parse(
                stdout=exec_result.stdout,
                stderr=exec_result.stderr,
                exit_code=exec_result.exit_code,
                duration_seconds=exec_result.duration_seconds,
                timed_out=exec_result.timed_out,
            )

        except DockerDaemonUnavailableError:
            return PytestExecutionDetails(
                passed=False,
                exit_code=-1,
                raw_output="Docker daemon is unreachable.",
                error_summary=(
                    "Docker daemon is not running or unreachable."
                ),
                duration_seconds=0.0,
                timed_out=False,
            )

        except DockerSandboxError as err:
            return PytestExecutionDetails(
                passed=False,
                exit_code=-1,
                raw_output=str(err),
                error_summary=f"Sandbox execution error: {str(err)}",
                duration_seconds=0.0,
                timed_out=False,
            )

        finally:
            # Always remove staged temporary workspace
            self.sandbox.cleanup_isolated_workspace(
                temp_workspace
            )

    def run_tests(
        self,
        workspace_path: Union[str, Path],
        test_file_paths: Optional[List[str]] = None,
        pytest_args: Optional[List[str]] = None,
        timeout: Optional[int] = None,
    ) -> TestResult:
        """Execute tests and map results to the shared TestResult model."""

        details = self.execute(
            workspace_path=workspace_path,
            test_file_paths=test_file_paths,
            pytest_args=pytest_args,
            timeout=timeout,
        )

        return details.to_test_result()

    def update_agent_state(
        self,
        state: AgentState,
        test_result: TestResult,
    ) -> AgentState:
        """
        Apply test execution outcomes to the shared LangGraph AgentState.
        """

        updated_state = dict(state)

        updated_state["test_results"] = test_result.model_dump()
        updated_state["is_test_passed"] = test_result.passed

        if (
            "logs" not in updated_state
            or updated_state["logs"] is None
        ):
            updated_state["logs"] = []

        updated_state["current_agent"] = "Testing Agent"

        if test_result.passed:
            updated_state["status"] = "reviewing"

            updated_state["logs"].append(
                f"[Testing Agent] Pytest execution PASSED: "
                f"{test_result.passed_tests}/"
                f"{test_result.total_tests} tests succeeded."
            )

        else:
            current_retries = updated_state.get(
                "retry_count",
                0,
            )

            updated_state["retry_count"] = current_retries + 1
            updated_state["status"] = "debugging"

            updated_state["logs"].append(
                f"[Testing Agent] Pytest execution FAILED: "
                f"{test_result.failed_tests}/"
                f"{test_result.total_tests} failed "
                f"(Retry attempt {updated_state['retry_count']})."
            )

            if test_result.error_summary:
                updated_state["logs"].append(
                    f"[Testing Agent Diagnostic] "
                    f"{test_result.error_summary[:300]}"
                )

        return updated_state
