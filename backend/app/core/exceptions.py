"""Domain exceptions.

Services raise these without knowing anything about HTTP; `error_handlers.py`
maps each class to a status code and the standard error envelope.
"""

from typing import Any


class DomainError(Exception):
    code: str = "DOMAIN_ERROR"

    def __init__(self, message: str, *, code: str | None = None, details: Any = None) -> None:
        super().__init__(message)
        self.message = message
        if code:
            self.code = code
        self.details = details


class UnauthorizedError(DomainError):
    code = "UNAUTHORIZED"


class ForbiddenError(DomainError):
    code = "FORBIDDEN"


class NotFoundError(DomainError):
    code = "NOT_FOUND"


class ConflictError(DomainError):
    code = "CONFLICT"


class ValidationFailedError(DomainError):
    code = "VALIDATION_FAILED"


class UnsupportedFileError(DomainError):
    code = "UNSUPPORTED_FILE"


class PayloadTooLargeError(DomainError):
    code = "PAYLOAD_TOO_LARGE"


class UnprocessableDocumentError(DomainError):
    code = "UNPROCESSABLE_DOCUMENT"


class LLMUnavailableError(Exception):
    """Internal: the LLM could not produce a valid answer. Services catch it and fall back.

    Never reaches a controller.
    """

    def __init__(self, task: str, reason: str) -> None:
        super().__init__(f"LLM unavailable for task '{task}': {reason}")
        self.task = task
        self.reason = reason
