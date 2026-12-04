from typing import Any, Literal

from pydantic import BaseModel

NodeType = Literal["job", "candidate", "skill", "domain"]
EdgeType = Literal["REQUIRES", "HAS_SKILL", "BELONGS_TO", "RELATED_TO"]


class GraphNode(BaseModel):
    id: str            # "job:<id>", "candidate:<profile_id>", "skill:<key>", "domain:<category>"
    type: NodeType
    label: str
    data: dict[str, Any] = {}


class GraphEdge(BaseModel):
    source: str
    target: str
    type: EdgeType
    data: dict[str, Any] = {}


class GraphResponse(BaseModel):
    job_id: str
    evaluation_id: str | None
    nodes: list[GraphNode]
    edges: list[GraphEdge]
