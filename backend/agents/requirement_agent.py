
"""
Requirement Analysis Agent for Multi-Agent AI DevTeam / AutoDev.
Uses the modern Google GenAI SDK to produce structured RequirementSpec.
"""

import json
import time
from google import genai
from google.genai import types

from backend.config import config
from backend.schemas.state import AgentState, RequirementSpec


def get_gemini_client():
    """Create a Gemini client with an explicit request timeout."""
    if not config.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not configured.")

    return genai.Client(
        api_key=config.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=60000)
    )


def run_requirement_agent(state: AgentState) -> AgentState:
    """Analyze the user request and generate a structured RequirementSpec."""

    user_prompt = state.get("user_prompt", "")

    if "logs" not in state or state["logs"] is None:
        state["logs"] = []

    state["current_agent"] = "Requirement Analysis Agent"
    state["status"] = "analyzing"
    state["logs"].append(
        f"[Requirement Agent] Analyzing request: '{user_prompt}'"
    )

    system_prompt = f"""
You are an expert Senior Software Systems Architect.
Analyze the following user request and generate detailed, professional software engineering requirements.

User Request: {user_prompt}

You MUST return a JSON object matching this exact schema:
{{
    "project_title": "Concise, professional project title",
    "functional_requirements": [
        "Requirement 1...",
        "Requirement 2..."
    ],
    "non_functional_requirements": [
        "Performance / security / scalability requirement 1...",
        "Requirement 2..."
    ],
    "tech_stack": [
        "e.g. Python 3.11",
        "FastAPI",
        "PostgreSQL",
        "Pytest",
        "Docker"
    ],
    "acceptance_criteria": [
        "Criterion 1...",
        "Criterion 2..."
    ]
}}
Ensure the requirements are specific, modern, and production-grade.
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
                    f"[Requirement Agent] Temporary API error "
                    f"({error_code}). Retrying in {wait_time} seconds "
                    f"(attempt {attempt + 2}/3)."
                )

                time.sleep(wait_time)

        if not response.text:
            raise ValueError("Gemini returned an empty response.")

        spec_dict = json.loads(response.text)

        validated_spec = RequirementSpec(**spec_dict)
        state["requirement_spec"] = validated_spec.model_dump()

        state["logs"].append(
            f"[Requirement Agent] Successfully generated specifications for: "
            f"{validated_spec.project_title}"
        )
        state["logs"].append(
            f"[Requirement Agent] Identified "
            f"{len(validated_spec.functional_requirements)} functional "
            f"requirements and "
            f"{len(validated_spec.acceptance_criteria)} acceptance criteria."
        )

    except Exception as e:
        state["logs"].append(
            f"[Requirement Agent Error] Generation failed: {str(e)}"
        )

        fallback_spec = RequirementSpec(
            project_title="Software Project",
            functional_requirements=[
                user_prompt,
                "CRUD operations",
                "RESTful API endpoints"
            ],
            non_functional_requirements=[
                "High reliability",
                "Clean modular code structure",
                "Fast response times"
            ],
            tech_stack=[
                "Python 3.11",
                "FastAPI",
                "Pytest",
                "Docker"
            ],
            acceptance_criteria=[
                "All endpoints respond with appropriate HTTP status codes",
                "Unit and integration tests pass cleanly"
            ]
        )

        state["requirement_spec"] = fallback_spec.model_dump()

    return state
