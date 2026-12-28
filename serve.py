#!/usr/bin/env python3
"""PinFlow static dev server. Runs on FlowCore's (tools/flowcore)."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'tools', 'flowcore'))
from flowserve import run  # noqa: E402

if __name__ == '__main__':
    run(name='PinFlow', slug='pinflow', port=8094, root=HERE,
        roots={'index.html', 'CHANGELOG.md', 'css', 'js', 'vendor', 'assets', 'projects', 'docs'}, saves='Your table saves in this browser.')
