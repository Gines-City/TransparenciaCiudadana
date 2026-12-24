"""Load some functions (and constants) of a tools/ script without running it. The scripts read
sys.argv and start working when loaded, and are run with python3 -I (so they can't import each
other): the script's imports and the named top-level functions and assignments are taken from
the source with ast and run in a fresh namespace. An import of a module that is not installed
is skipped."""
import ast


def functions(path, *names):
    tree = ast.parse(open(path, encoding="utf-8").read(), path)

    def named(node):
        if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
            return {node.name}
        if isinstance(node, ast.Assign):
            return {t.id for t in node.targets if isinstance(t, ast.Name)}
        return set()

    wanted = [n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom)) or named(n) & set(names)]
    missing = set(names) - set().union(*(named(n) for n in wanted))
    if missing:
        raise LookupError(f"{path}: {sorted(missing)} not found")
    namespace = {}
    for node in wanted:
        try:
            exec(compile(ast.Module(body=[node], type_ignores=[]), path, "exec"), namespace)
        except ModuleNotFoundError:
            # A third-party module the tested functions don't use (access_parser in conprel).
            if not isinstance(node, (ast.Import, ast.ImportFrom)):
                raise
    return namespace
