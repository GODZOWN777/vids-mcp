#!/bin/bash
# Double-click on the Mac to serve Joe's Music Stand to the iPad.
cd "$(dirname "$0")" || exit 1
exec python3 serve.py
