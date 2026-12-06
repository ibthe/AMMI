# AMMI — AI Development Instructions

These instructions apply to the entire AMMI repository. Follow them before changing code.

## Project context

- AMMI is a local-first desktop photo-to-video montage application.
- Current stack: Electron, plain JavaScript/HTML/CSS, Node.js, and FFmpeg.
- First release target: Apple Silicon macOS. Keep future Windows support in mind, but do not add platform complexity without a concrete requirement.
- Core workflow: import photos, optionally add one audio track, choose 16:9 or 9:16, set photo duration, export MP4 (H.264/AAC).
- Media should remain on the user's computer. Do not introduce accounts, telemetry, cloud uploads, or subscriptions without explicit product approval.

## ECC engineering workflow

Use the ECC skills and agents when they are installed and available in the active coding harness.

1. **Understand first:** inspect the relevant files, current architecture, package scripts, and existing behavior before editing.
2. **Plan meaningful work:** for a feature, refactor, or multi-file bug, use the ECC planner/architect workflow (for example, `$plan` or the available ECC planner skill). State the intended files and risks before implementation.
3. **Test-first where practical:** reproduce bugs and add or update focused tests before implementation. Do not claim tests passed unless they were actually run.
4. **Implement narrowly:** make the smallest coherent change. Preserve existing working behavior and avoid unrelated rewrites or dependency additions.
5. **Review:** after code changes, use the available ECC code-reviewer and security-reviewer skills where relevant. Check the final diff for regressions and accidental files.
6. **Verify:** run the relevant checks/build commands and report exact results, including anything not tested.
7. **Document:** update README or inline documentation when user-visible behavior, setup, or build steps change.

If ECC is not installed in the current environment, follow the same workflow manually. Never pretend an unavailable agent or skill was invoked.

## AMMI-specific engineering rules

- Treat Electron's main process as privileged and the renderer as untrusted UI.
- Keep `contextIsolation: true`, `nodeIntegration: false`, and use a narrow preload API. Do not expose unrestricted Node.js, shell, or filesystem access to the renderer.
- Validate file paths, selected media, and IPC payloads at process boundaries. Handle missing files, unsupported formats, FFmpeg failures, and cancellation with clear user-facing errors.
- Never build shell command strings from filenames or other user input. Pass FFmpeg arguments as an argument array using safe process APIs.
- Resolve FFmpeg from the packaged app first, then documented development locations. Do not require users to configure PATH manually.
- Keep source media untouched. Export to a predictable output location and avoid overwriting user files without confirmation.
- Support paths containing spaces, Unicode characters, and non-Latin filenames.
- Keep the interface simple and beginner-friendly. Prefer clear progress, useful error messages, and cancellable long-running work.
- Avoid heavyweight dependencies and background services unless they solve a demonstrated need.
- Keep platform-specific code isolated. Do not break macOS builds while preparing Windows support.

## Definition of done

A change is complete only when:
- the requested behavior is implemented;
- relevant tests or manual verification have actually been performed;
- no secrets, personal media, build outputs, or machine-specific paths were committed;
- the final response summarizes changed files, checks run, and known limitations.
