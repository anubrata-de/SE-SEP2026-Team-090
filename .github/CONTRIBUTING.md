# Contributing

Thanks for contributing to SE-SEP2026-Team-090, the Student Mentoring & Career Support Platform.

Project maintainer: [Samyabrata Roy](https://github.com/samyaroy).

## Project team

- [Soumya Mazumdar](https://github.com/mazumdarsoumya)
- [Anubrata De](https://github.com/anubrata-de)
- [Samyabrata Roy](https://github.com/samyaroy) — Maintainer
- [Sayantan Dey](https://github.com/22f3002449)

Project repository: [SE-SEP2026-Team-090](https://github.com/anubratade2109/SE-SEP2026-Team-090). See [License.md](../License.md) for attribution and the copyright notice.

## Getting started

- Read [README.md](../README.md) and [PRODUCT.md](../PRODUCT.md) for the project overview, proposed requirements, and decision log.
- Check existing issues and pull requests before starting work to avoid duplication.
- Discuss substantial changes in an issue or pull request before implementation. Distinguish proposed decisions from team-agreed and client-confirmed requirements, as described in PRODUCT.md.

For frontend prerequisites, installation, development commands, and demo accounts, follow [frontend/README.md](../frontend/README.md). Run `npm test` and `npm run build` from the `frontend` directory when changing frontend code.

For the backend (FastAPI and PostgreSQL), follow [backend/README.md](../backend/README.md). Run `pytest` from the `backend` directory when changing backend code. When you change the API or the models, regenerate `openapi.yaml` with `python -m app.openapi_doc` and `app/db/schema.sql` with `python -m app.db.schema`; the tests fail if either is out of date. [start-local.sh](../start-local.sh) starts the backend and the frontend together.

Document setup and validation commands alongside any new components you add.

## Making changes

1. Clone the repository. If you do not have write access, fork it first and clone your fork.
2. Create a branch from the latest `main`, using a descriptive name such as `docs/update-requirements` or `feat/mentor-search`.
3. Keep changes focused on one issue or feature and follow the conventions of the files you edit.
4. Update relevant documentation when behavior, requirements, or setup steps change.
5. Review your diff, check for accidental files or secrets, and commit with a clear message.
6. Push your branch and open a pull request targeting `main`.

## Validation

- For documentation changes, check links, Markdown formatting, and consistency with the product requirements.
- For code changes, run the relevant checks available in the project and add or update tests for changed behavior where appropriate.
- When implementing permissions or ownership rules, include tests for both allowed and denied access described in PRODUCT.md.
- Record the checks you ran and their results in the pull request. Explain any checks you could not run.
- Review the CodeQL workflow results and address findings relevant to your changes.

## Pull requests

Include a concise description of the problem, the changes made, and how you validated them. Link related issues and include screenshots for visible interface changes when helpful. Call out unresolved product decisions or changes that require client confirmation.

Keep pull requests small enough to review, respond constructively to feedback, and resolve review comments before requesting a merge.

## Reporting issues

For bugs, include reproduction steps, expected and actual behavior, and relevant environment details. Remove credentials and personal information from logs or screenshots. For feature requests, describe the user need and how the proposal relates to the product requirements.

Do not include sensitive vulnerability details in public issues. [SECURITY.md](../SECURITY.md) currently contains a template; contact a project maintainer privately to establish a reporting channel until a project-specific process is documented.

## Working together

Be respectful, explain technical disagreements clearly, and keep feedback focused on the work. Submit only material you have permission to contribute and identify any third-party sources and applicable licenses.
