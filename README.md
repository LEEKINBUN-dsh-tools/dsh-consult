# dsh-consult

A consult room beside a DSH session. Before a plan is delivered, or when the
main model is stuck, the current model asks the read-only relay model
`gpt-6.2-sol` for a second opinion. The user's verbatim core requirements are
approved as a brief; the plan must carry a requirement trace. Sol may read
workspace files and ask the user or the caller, but it cannot execute.

See [README.zh.md](README.zh.md) for the full contract (Chinese).

## Install

```sh
dsh plugin --profile desktop add file:E:/dsh-plugins/dsh-consult
```

Reload the host/page; a "Consult" tab appears beside Statistics.

## Configuration

Defaults target the OpenAI-compatible relay at `https://api.zgonline.top/v1`
with model `gpt-6.2-sol`; the key is read from `SOL_API_KEY` or
`D:\Chrome Download\apikey.txt`. All fields are listed in the Chinese README.

## Boundaries

Read-only, workspace-scoped text files; no writes, commands, browser, or DSH
tools for Sol. At most 4 tool calls and 2 questions per consult. The brief
approval is a hard gate on `exit_plan_mode`; plan review is advisory by default
(`enforcePlanReview` opts into the hard review gate).

## License

MIT