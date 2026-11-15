from pydantic import BaseModel, ConfigDict


class Model(BaseModel):
    """Base for request and response bodies. Field names match frontend/src/types/models.ts."""

    model_config = ConfigDict(str_strip_whitespace=True, from_attributes=True)
