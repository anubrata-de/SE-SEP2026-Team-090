"""Paginated lists, shaped like the frontend's Paginated<T>: {items, total, page, page_size}."""

from collections.abc import Sequence
from typing import Generic, TypeVar

from pydantic import BaseModel

MAX_PAGE_SIZE = 100

T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


def paginate(items: Sequence[T], page: int, page_size: int) -> Page[T]:
    """One page of an already sorted list. A page past the end is empty, with the true total."""
    start = (page - 1) * page_size
    return Page[T](items=list(items[start : start + page_size]), total=len(items), page=page, page_size=page_size)
