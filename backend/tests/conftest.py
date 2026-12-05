import os
import tempfile

# Configure before the app modules are imported.
_tmp = tempfile.mkdtemp(prefix="cfide-test-")
os.chmod(_tmp, 0o755)  # an unprivileged runner uid must be able to traverse it
os.environ.setdefault("CFIDE_WORK_DIR", os.path.join(_tmp, "work"))
os.environ.setdefault("CFIDE_DATA_DIR", os.path.join(_tmp, "data"))
os.environ.setdefault("CFIDE_ALLOWED_HOSTS", "testserver")  # FastAPI TestClient's Host header
