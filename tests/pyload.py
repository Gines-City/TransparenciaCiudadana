"""Load some functions of a tools/ script without running it. The scripts read sys.argv and
start working when loaded, and are run with python3 -I (so they can't import each other):
the named top-level functions are taken from the source with ast and run in a fresh namespace."""
import ast
import re


def functions(path, *names):
    tree = ast.parse(open(path, encoding="utf-8").read(), path)
    wanted = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names]
    missing = set(names) - {n.name for n in wanted}
    if missing:
        raise LookupError(f"{path}: {sorted(missing)} not found")
    namespace = {"re": re}
    exec(compile(ast.Module(body=wanted, type_ignores=[]), path, "exec"), namespace)
    return namespace
