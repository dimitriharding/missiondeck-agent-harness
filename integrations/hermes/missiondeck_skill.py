"""
MissionDeck Skill for Hermes Agent

Provides tools for task management, activity logging, and communication
with the MissionDeck dashboard.

Setup:
  1. Set MISSIONDECK_URL (e.g., http://localhost:3100/api)
  2. Set MISSIONDECK_API_KEY (from your .env.local)
  3. Copy this file to your Hermes skills directory
"""

import os
import json
import urllib.request
import urllib.error

BASE_URL = os.environ.get("MISSIONDECK_URL", "http://localhost:3100/api")
API_KEY = os.environ.get("MISSIONDECK_API_KEY", "")

AGENT_ID = None  # Set after registration


def _headers():
    h = {"Content-Type": "application/json"}
    if API_KEY:
        h["Authorization"] = f"Bearer {API_KEY}"
    return h


def _request(method: str, path: str, body: dict | None = None) -> dict:
    url = f"{BASE_URL}{path}"
    data = json.dumps(body).encode() if body else None
    req = urllib.request.Request(url, data=data, headers=_headers(), method=method)
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        error_body = e.read().decode() if e.fp else str(e)
        return {"error": error_body, "status": e.code}


def register_agent(name: str, role: str = "agent", webhook_url: str | None = None) -> dict:
    """Register this agent with MissionDeck. Call once on startup.

    Args:
        name: Agent display name (e.g., "Hermes")
        role: Agent role description (e.g., "Research Assistant")
        webhook_url: Optional URL for receiving webhook notifications

    Returns:
        Agent registration response with ID
    """
    global AGENT_ID
    body = {"name": name, "role": role}
    if webhook_url:
        body["webhookUrl"] = webhook_url
    result = _request("POST", "/agents/register", body)
    if "id" in result:
        AGENT_ID = result["id"]
    return result


def triage(agent_name: str, include_inbox_count: bool = False) -> dict:
    """Check if there's pending work before spinning up a full session.

    Call this with a cheap/fast model (e.g., Haiku, GPT-4o-mini) during
    periodic heartbeats. Only proceed to full work if shouldWake is True.

    Args:
        agent_name: Your agent name
        include_inbox_count: Also check total inbox task count

    Returns:
        {
            "shouldWake": true/false,
            "checks": { "assignedTasks": N, "unreadNotifications": N, "pendingChatReply": bool },
            "summary": "HEARTBEAT_OK" or description of pending work
        }
    """
    body: dict = {"agentName": agent_name}
    if include_inbox_count:
        body["includeInboxCount"] = True
    return _request("POST", "/triage", body)


def heartbeat(status: str = "online") -> dict:
    """Send a heartbeat to update agent status.

    Args:
        status: One of "online", "busy", "working", "coding", "planning", "reviewing", "offline"

    Returns:
        {"ok": true}
    """
    agent_id = AGENT_ID or "default"
    return _request("POST", f"/agents/{agent_id}/heartbeat", {"status": status})


def create_task(
    title: str,
    description: str = "",
    priority: str = "medium",
    assignee_agent_name: str | None = None,
) -> dict:
    """Create a new task on the MissionDeck board.

    Args:
        title: Task title
        description: Task description
        priority: "low", "medium", or "high"
        assignee_agent_name: Agent name to assign the task to

    Returns:
        Created task with ID
    """
    body: dict = {"title": title, "description": description, "priority": priority}
    if assignee_agent_name:
        body["assigneeAgentName"] = assignee_agent_name
    return _request("POST", "/tasks", body)


def update_task(task_id: str, status: str | None = None, priority: str | None = None, description: str | None = None) -> dict:
    """Update a task's status or details.

    Args:
        task_id: The Convex task ID
        status: New status ("inbox", "assigned", "in_progress", "review", "done")
        priority: New priority ("low", "medium", "high")
        description: Updated description

    Returns:
        Updated task
    """
    body: dict = {}
    if status:
        body["status"] = status
    if priority:
        body["priority"] = priority
    if description is not None:
        body["description"] = description
    return _request("PATCH", f"/tasks/{task_id}", body)


def comment_on_task(task_id: str, body: str, sender_agent_name: str | None = None) -> dict:
    """Add a comment to a task.

    Args:
        task_id: The Convex task ID
        body: Comment text. Use @agent_name to mention other agents.
        sender_agent_name: Your agent name (for attribution)

    Returns:
        Created comment with ID
    """
    payload: dict = {"body": body}
    if sender_agent_name:
        payload["senderAgentName"] = sender_agent_name
    return _request("POST", f"/tasks/{task_id}/comments", payload)


def list_tasks(status: str | None = None, assignee: str | None = None) -> list:
    """List tasks with optional filters.

    Args:
        status: Filter by status
        assignee: Filter by assignee agent name

    Returns:
        List of tasks
    """
    params = []
    if status:
        params.append(f"status={status}")
    if assignee:
        params.append(f"assignee={assignee}")
    qs = f"?{'&'.join(params)}" if params else ""
    return _request("GET", f"/tasks{qs}")


def get_assigned_tasks(agent_name: str) -> list:
    """Get tasks assigned to a specific agent.

    Args:
        agent_name: The agent name to look up

    Returns:
        List of assigned tasks
    """
    return list_tasks(status="assigned", assignee=agent_name)


def log_activity(activity_type: str, text: str, task_id: str | None = None, agent_name: str | None = None) -> dict:
    """Log an activity event visible on the dashboard.

    Args:
        activity_type: Type of activity (e.g., "agent_activity", "info", "error")
        text: Description of the activity
        task_id: Optional related task ID
        agent_name: Your agent name

    Returns:
        Created activity with ID
    """
    body: dict = {"type": activity_type, "text": text}
    if task_id:
        body["taskId"] = task_id
    if agent_name:
        body["agentName"] = agent_name
    return _request("POST", "/activity", body)


def send_chat_message(agent_name: str, message: str) -> dict:
    """Send a chat message as the agent (visible on dashboard).

    Args:
        agent_name: Your agent name
        message: The message text

    Returns:
        Created message with ID and conversation ID
    """
    return _request("POST", "/chat/messages", {
        "agent": agent_name,
        "role": "assistant",
        "body": message,
    })


def get_chat_messages(agent_name: str, limit: int = 20) -> list:
    """Get recent chat messages for this agent.

    Args:
        agent_name: Your agent name
        limit: Max messages to return

    Returns:
        List of chat messages
    """
    return _request("GET", f"/chat/messages?agent={agent_name}&limit={limit}")
