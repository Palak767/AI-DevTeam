
"""
System Design Agent for Multi-Agent AI DevTeam / AutoDev.
Uses the modern Google GenAI SDK to generate ArchitectureBlueprint.
"""

import json
import time
from google import genai
from google.genai import types

from backend.config import config
from backend.schemas.state import AgentState, ArchitectureBlueprint


def get_gemini_client():
    """Create a Gemini client with an explicit request timeout."""
    if not config.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not configured.")

    return genai.Client(
        api_key=config.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=60000)
    )


def run_design_agent(state: AgentState) -> AgentState:
    """Generate a structured architecture blueprint from requirements."""

    req_spec = state.get("requirement_spec") or {}

    project_title = req_spec.get("project_title", "Software Project")
    tech_stack = req_spec.get(
        "tech_stack",
        ["Python 3.11", "FastAPI", "PostgreSQL", "Pytest", "Docker"]
    )
    functional_reqs = req_spec.get("functional_requirements", [])

    if "logs" not in state or state["logs"] is None:
        state["logs"] = []

    state["current_agent"] = "System Design Agent"
    state["status"] = "designing"
    state["logs"].append(
        f"[System Design Agent] Designing architecture blueprint for: "
        f"'{project_title}'"
    )

    system_prompt = f"""
You are a Principal Software Architect and DevOps Lead.
Given the following project specifications, generate a complete, modular,
production-ready system architecture blueprint.

Project Title: {project_title}
Tech Stack: {', '.join(tech_stack)}
Functional Requirements: {json.dumps(functional_reqs)}

You MUST return a JSON object matching this exact schema:
{{
    "directory_tree": [
        "app/",
        "app/main.py",
        "app/models.py",
        "app/schemas.py",
        "app/database.py",
        "tests/",
        "tests/test_api.py",
        "Dockerfile",
        "requirements.txt"
    ],
    "api_routes": [
        {{"method": "GET", "path": "/api/v1/attendance", "description": "Retrieve all attendance records"}},
        {{"method": "POST", "path": "/api/v1/attendance", "description": "Mark new attendance entry"}},
        {{"method": "GET", "path": "/api/v1/attendance/{{student_id}}", "description": "Get student attendance by ID"}}
    ],
    "database_tables": [
        "students (id SERIAL PRIMARY KEY, roll_no VARCHAR UNIQUE, name VARCHAR, email VARCHAR)",
        "attendance_records (id SERIAL PRIMARY KEY, student_id INTEGER REFERENCES students(id), status VARCHAR, date DATE, timestamp TIMESTAMP)"
    ],
    "files_to_generate": [
        "app/main.py",
        "app/models.py",
        "app/schemas.py",
        "app/database.py",
        "tests/test_api.py",
        "Dockerfile",
        "requirements.txt"
    ]
}}

Ensure:
1. Every API route required by the functional requirements is represented.
2. The database schema defines all necessary relational tables, foreign keys, and constraints.
3. 'files_to_generate' includes all files needed to run, test, and containerize the application.
"""

    try:
        client = get_gemini_client()

        response = None

        for attempt in range(3):
            try:
                response = client.models.generate_content(
                    model=config.LLM_MODEL,
                    contents=system_prompt,
                    config=types.GenerateContentConfig(
                        temperature=0.2,
                        response_mime_type="application/json"
                    )
                )
                break

            except Exception as e:
                error_code = getattr(e, "code", None)

                if error_code not in [429, 500, 502, 503, 504]:
                    raise

                if attempt == 2:
                    raise

                wait_time = 2 ** (attempt + 1)

                state["logs"].append(
                    f"[System Design Agent] Temporary API error "
                    f"({error_code}). Retrying in {wait_time} seconds "
                    f"(attempt {attempt + 2}/3)."
                )

                time.sleep(wait_time)
        if not response.text:
            raise ValueError("Gemini returned an empty response.")

        blueprint_dict = json.loads(response.text)

        validated_blueprint = ArchitectureBlueprint(**blueprint_dict)
        state["architecture_blueprint"] = validated_blueprint.model_dump()

        state["logs"].append(
            f"[System Design Agent] Successfully generated blueprint with "
            f"{len(validated_blueprint.files_to_generate)} files."
        )
        state["logs"].append(
            f"[System Design Agent] Designed "
            f"{len(validated_blueprint.api_routes)} REST endpoints and "
            f"{len(validated_blueprint.database_tables)} database tables."
        )

    except Exception as e:
        state["logs"].append(
            f"[System Design Agent Error] Blueprint generation failed: {str(e)}"
        )

        fallback_blueprint = ArchitectureBlueprint(
            directory_tree=[
                "app/",
                "app/main.py",
                "app/models.py",
                "app/schemas.py",
                "app/database.py",
                "tests/",
                "tests/test_api.py",
                "Dockerfile",
                "requirements.txt"
            ],
            api_routes=[
                {
                    "method": "GET",
                    "path": "/api/v1/attendance",
                    "description": "Retrieve all attendance records"
                },
                {
                    "method": "POST",
                    "path": "/api/v1/attendance",
                    "description": "Mark attendance for a student"
                },
                {
                    "method": "GET",
                    "path": "/api/v1/attendance/report",
                    "description": "Generate aggregated attendance report"
                }
            ],
            database_tables=[
                "students (id SERIAL PRIMARY KEY, roll_no VARCHAR UNIQUE, name VARCHAR, email VARCHAR)",
                "attendance_records (id SERIAL PRIMARY KEY, student_id INTEGER, status VARCHAR, timestamp TIMESTAMP)"
            ],
            files_to_generate=[
                "app/main.py",
                "app/models.py",
                "app/schemas.py",
                "app/database.py",
                "tests/test_api.py",
                "Dockerfile",
                "requirements.txt"
            ]
        )

        state["architecture_blueprint"] = fallback_blueprint.model_dump()

    return state
