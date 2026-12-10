"""JSON in/out CLI; emits no private data on validation failures."""

import argparse
import json
from pathlib import Path
import sys

from .engine import generate_plan
from .catalogue import prepare_request
from .sheets import generate_sheet_plan


def main():
    parser = argparse.ArgumentParser(description="Generate a DSA study proposal from JSON")
    parser.add_argument("request", type=Path)
    parser.add_argument("--catalogue", type=Path)
    parser.add_argument("--curation", type=Path)
    parser.add_argument("--sheet", type=Path)
    args = parser.parse_args()
    try:
        request = json.loads(args.request.read_text(encoding="utf-8"))
        if args.sheet and (args.catalogue or args.curation):
            raise ValueError("--sheet cannot be combined with --catalogue or --curation")
        if bool(args.catalogue) != bool(args.curation):
            raise ValueError("--catalogue and --curation must be supplied together")
        if args.catalogue:
            request = prepare_request(request,
                                      json.loads(args.catalogue.read_text(encoding="utf-8")),
                                      json.loads(args.curation.read_text(encoding="utf-8")))
        proposal = generate_sheet_plan(request, json.loads(args.sheet.read_text(encoding="utf-8"))) if args.sheet else generate_plan(request)
    except (ValueError, OSError) as error:
        print(f"Invalid planning request: {error}", file=sys.stderr)
        return 2
    print(json.dumps(proposal, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
