"""Cloudera AI application entry point: serves the demo on CDSW_APP_PORT."""

import os
import sys
from pathlib import Path

try:
    HERE = Path(__file__).resolve().parent
except NameError:
    HERE = Path(os.environ.get("AMP_ROOT", "/home/cdsw")) / "amp"
sys.path.insert(0, str(HERE))

import server  # noqa: E402

server.main()
