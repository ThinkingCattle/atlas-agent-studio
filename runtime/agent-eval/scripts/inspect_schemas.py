"""Print request schema field lists for the lead's import/batch scripts."""

from agent_eval.schemas.case import CaseCreate
from agent_eval.schemas.environment import EnvironmentCreate
from agent_eval.schemas.task import TaskCreate

for cls in (EnvironmentCreate, TaskCreate, CaseCreate):
    print(f"\n=== {cls.__name__} (extra={cls.model_config.get('extra', 'ignore')}) ===")
    for name, f in cls.model_fields.items():
        req = "REQUIRED" if f.is_required() else f"default={f.default!r}"
        if f.default_factory is not None:
            req = "factory"
        ann = getattr(f.annotation, "__name__", str(f.annotation))
        print(f"  {name}: {ann} | {req} | {f.description or ''}"[:200])
