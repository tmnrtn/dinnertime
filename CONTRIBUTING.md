# Contributing

Bug reports, ideas and pull requests are welcome. For anything bigger than a fix, open an issue first, so that nobody's work is wasted.

- `README.md` → *How it works* and *Developing* say how it fits together and how to run the tests.
- `CLAUDE.md` has the rules, for people as much as for Claude Code. The ones that matter most: it has to work mid-cook with no server, times
  never change under someone who's cooking, and no meat time goes in, or gets shorter, without a source.
- There's no build step, no framework and no third-party code in the page, and the server is Python's standard library plus `anthropic`.
  Please keep it so.
- Changes go to `main` through a pull request, with CI passing. They're squashed into one commit, whose message is the pull request's title.

By contributing, you agree that your work is under the project's licence, the [AGPL-3.0](LICENSE).
