
from typing import Literal

from langgraph.graph import StateGraph, END, START

from backend.schemas.state import AgentState
from backend.config import config

# Import actual agent implementations.
# If an agent is unavailable, fail immediately instead of
# silently substituting a fake implementation.

from backend.agents.requirement_agent import run_requirement_agent
from backend.agents.design_agent import run_design_agent
from backend.agents.code_gen_agent import run_code_generation_agent
from backend.agents.testing_agent import run_testing_agent
from backend.agents.bug_detection_agent import run_bug_agent
from backend.agents.review_agent import run_review_agent


def test_evaluation_router(
    state: AgentState
) -> Literal["bug_node", "review_node"]:

    is_passed = state.get("is_test_passed", False)
    retry_count = state.get("retry_count", 0)

    if is_passed:
        state["logs"].append(
            "[LangGraph Router] Tests passed. Proceeding to code review."
        )
        return "review_node"

    if retry_count < config.MAX_RETRY_LIMIT:
        state["logs"].append(
            f"[LangGraph Router] Tests failed. "
            f"Routing to Bug Agent "
            f"(Retry {retry_count + 1}/{config.MAX_RETRY_LIMIT})."
        )
        return "bug_node"

    state["logs"].append(
        "[LangGraph Router] Maximum retries reached. "
        "Proceeding to review with unresolved test failures."
    )

    return "review_node"


def build_devteam_graph():

    workflow = StateGraph(AgentState)

    # Register actual agents as graph nodes.
    workflow.add_node("requirement_node", run_requirement_agent)
    workflow.add_node("design_node", run_design_agent)
    workflow.add_node("code_gen_node", run_code_generation_agent)
    workflow.add_node("testing_node", run_testing_agent)
    workflow.add_node("bug_node", run_bug_agent)
    workflow.add_node("review_node", run_review_agent)

    # Main execution sequence.
    workflow.add_edge(START, "requirement_node")
    workflow.add_edge("requirement_node", "design_node")
    workflow.add_edge("design_node", "code_gen_node")
    workflow.add_edge("code_gen_node", "testing_node")

    # Conditional routing after testing.
    workflow.add_conditional_edges(
        "testing_node",
        test_evaluation_router,
        {
            "bug_node": "bug_node",
            "review_node": "review_node"
        }
    )

    # Re-test after debugging.
    workflow.add_edge("bug_node", "testing_node")

    # End workflow after review.
    workflow.add_edge("review_node", END)

    return workflow.compile()


devteam_app = build_devteam_graph()

# Alias used by the FastAPI integration.
app_graph = devteam_app


__all__ = [
    "build_devteam_graph",
    "devteam_app",
    "app_graph"
]
