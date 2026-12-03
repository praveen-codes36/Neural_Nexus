"""Database repository classes for ExamSync institutional entities."""

from engine.db.repositories.allocations import AllocationRepository
from engine.db.repositories.institutional import InstitutionalRepository

__all__ = ["AllocationRepository", "InstitutionalRepository"]
