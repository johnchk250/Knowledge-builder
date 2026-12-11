#!/usr/bin/env sh
cd "$(dirname "$0")" || exit 1
if [ -x .venv/bin/python ]; then
  exec .venv/bin/python -m chp.verify --data data/plant
fi
exec python3 -m chp.verify --data data/plant
