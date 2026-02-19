"""Custom exception hierarchy."""


class IgentError(Exception):
    """Base exception for all Igent errors."""


class AuthenticationError(IgentError):
    """Raised when authentication fails."""


class ChannelError(IgentError):
    """Raised when a channel operation fails."""


class FilterError(IgentError):
    """Raised when message filtering fails."""


class ProtocolError(IgentError):
    """Raised when a protocol violation is detected."""


class ConfigurationError(IgentError):
    """Raised when configuration is invalid or missing."""
