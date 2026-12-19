Go through the checks in `checklist.md`, in order. `checks.json` has the same checks with their `id`.

For each check:

1. Follow its steps with the `device` tools. Take a `snapshot` to see what is on the screen and to get the references you press. Use `open` with `relaunch` when a check needs the app to start fresh.
2. Compare what you see with what the check expects.
3. Save a `screenshot` that shows the result. Start its name with the id of the check, e.g. `3-empty-cart`: a `pass` without a screenshot of its own doesn't count.
4. Write `results.json` again, whole, with every check you have finished so far. If the run is cut short, what you had finished still counts.

`results.json` is a list like this:

```json
[
  {
    "id": 1,
    "result": "pass",
    "screenshots": ["1-home"],
    "notes": "The home screen opened with the three tabs the check asks for."
  }
]
```

- `result` is `pass`, `fail` or `unsure`.
- `notes` is one to three plain sentences. For a `fail`, say what you did, what you expected and what you saw, so that a developer can repeat it.

Don't spend more than a few attempts on one check: if you can't get there, it is `unsure`, and you go on with the next one.
