"""JSONL Record Types for Session Storage.

Defines Pydantic models for JSONL persistence format matching 02-session.md design:
- MetadataRecord: Session metadata lines
- MessageRecord: Message lines with nested message structure
- ContentItem types: Text, Image, ToolUse, ToolResult
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class TextContent(BaseModel):
    """Text content in content array."""

    type: str = Field(default="text")
    text: str


class ImageContent(BaseModel):
    """Image attachment in content array."""

    type: str = Field(default="image")
    image_url: str
    detail: str | None = Field(default=None)


class ToolUseContent(BaseModel):
    """Tool call initiated by assistant."""

    type: str = Field(default="tool_use")
    id: str
    name: str
    input: dict[str, object]


class ToolResultContent(BaseModel):
    """Tool execution result returned to user."""

    type: str = Field(default="tool_result")
    tool_use_id: str
    content: str | object
    is_error: bool | None = Field(default=None)


# Union type for content array items
ContentItem = TextContent | ImageContent | ToolUseContent | ToolResultContent


class ModelInfo(BaseModel):
    """Model information for assistant messages."""

    provider: str
    model: str


class UsageInfo(BaseModel):
    """Token usage statistics."""

    input_tokens: int
    output_tokens: int
    cache_read_tokens: int | None = Field(default=None)


class MessageObject(BaseModel):
    """Nested message object containing role and content array.

    Maps to 02-session.md §4.1.5
    """

    role: str
    content: list[ContentItem]


class MetadataRecord(BaseModel):
    """Metadata line in JSONL file.

    Maps to 02-session.md §4.1.3
    Pydantic v2: use alias for _type (leading underscore not allowed in field names).
    """

    model_config = ConfigDict(populate_by_name=True)

    record_type: str = Field(alias="_type", default="metadata")
    session_id: str
    created_at: int | None = Field(default=None)  # Only on first write
    updated_at: int
    last_active_at: int
    last_priority: str
    channel: str
    sender_id: str
    status: str


class MessageRecord(BaseModel):
    """Message line in JSONL file.

    Maps to 02-session.md §4.1.4
    Pydantic v2: use alias for _type (leading underscore not allowed in field names).
    """

    model_config = ConfigDict(populate_by_name=True)

    record_type: str = Field(alias="_type", default="message")
    version: str = Field(default="1.0")
    id: str
    parent_id: str | None = Field(default=None)
    timestamp: int
    session_id: str
    direction: str
    message: MessageObject
    channel: str | None = Field(default=None)
    sender_id: str | None = Field(default=None)
    priority: str | None = Field(default=None)
    model: ModelInfo | None = Field(default=None)
    usage: UsageInfo | None = Field(default=None)
