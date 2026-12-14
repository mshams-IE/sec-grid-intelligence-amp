# Executive Grid Intelligence: Cloudera AI AMP

An executive operating picture for an electricity utility, packaged as an Applied ML Prototype (AMP) for Cloudera AI. It shows live outages, substation health, customer impact and restoration planning on a map of the Kingdom. The Digital Experts answer in English and Arabic using a **Cloudera AI Inference** model, and every figure the model quotes is checked against the governed operating snapshot.

This is v9 of the SEC executive demo (`v9-executive-demo` in SE-AIdemo).

## What gets deployed

| Step | What happens |
|---|---|
| 1. Job: *Check Digital Expert model connection* | Calls the model endpoint once for chat and once for tool calling. **Deployment stops here** if the endpoint can't be reached or the settings are wrong, and the job log says what to fix. |
| 2. Application: *Executive Grid Intelligence* | Serves the prebuilt app and relays Digital Expert questions to the model. 1 vCPU, 2 GB. |

- **Runtime:** PBJ Workbench, Python 3.10, Standard edition. No `pip install`, no Node.js, no GPU.
- **Offline-ready:** the app loads no external maps, fonts or scripts, so it works on air-gapped workspaces. The only outbound call is to your model endpoint.

## Before you deploy

1. **A Cloudera AI Inference endpoint** serving a chat model that supports **tool calling** (for example a Llama 3.1 or 3.3 Instruct, or Mistral Instruct NIM). From the endpoint's page, note:
   - the **base URL** ending in `/v1`, for example `https://<inference-host>/namespaces/serving-default/endpoints/<endpoint-name>/v1`;
   - the **Model ID**.
2. **Git access to this private repository** from the Cloudera AI workbench:
   1. In Cloudera AI, open **User Settings → Outbound SSH** and copy your public SSH key.
   2. In GitHub, open this repository's **Settings → Deploy keys → Add deploy key**, paste the key and leave write access off.

## Deploy

1. In the Cloudera AI workbench, choose **New Project**.
2. Under **Initial Setup**, choose **AMPs** and paste the repository's SSH URL, for example `git@github.com:<owner>/<repo>.git`.
3. Fill in the settings:

   | Setting | Value |
   |---|---|
   | `EXPERT_BASE_URL` | The endpoint base URL ending in `/v1` |
   | `EXPERT_MODEL` | The endpoint's Model ID |
   | `EXPERT_API_KEY` | `auto` (the default) to use the workload's own CDP token from `/tmp/jwt`, refreshed on every request. Or paste a token or key allowed to call the endpoint. |
   | `EXPERT_CA_BUNDLE` | Leave empty, unless the endpoint certificate comes from a private CA the runtime doesn't trust. |

4. Choose a **PBJ Workbench, Python 3.10, Standard** runtime, then **Launch Project**.
5. When both steps are green, open **Applications → Executive Grid Intelligence**. The Digital Experts panel shows the model name next to the expert.

**If the check job fails,** open its log. It names the problem, for example:
- 401 or 403: a token problem;
- 404: the URL doesn't end in `/v1` or the model ID is wrong;
- unreachable: a network or CA problem.

Fix the value under **Project Settings → Advanced**, re-run the job from **Jobs**, then click **Retry** on the AMP status page.

## How the experts use the model

```text
Browser (Digital Expert) --POST /api/expert--> amp/server.py --> Cloudera AI Inference /v1/chat/completions
        ^  runs every tool on the governed snapshot          (adds the guard prompt and the auth header)
        +-- checks every figure and asset id in the answer against the tool results
```

- The key never reaches the browser. `GET /api/expert` reports only whether a model is configured and its name.
- If the model times out, returns an error or quotes a figure that doesn't match the data, that answer falls back to the prepared answer, so the demo never stalls on stage.
- Honest limits ("I can't see that") and clarifying questions are always answered by the app itself.

## Repository layout

```text
.project-metadata.yaml   AMP definition: settings, runtime, the check job and the application
amp/server.py            Python standard-library server: static app plus /api/expert proxy
amp/launch_app.py        Application entry point (binds 127.0.0.1:$CDSW_APP_PORT)
amp/check_model.py       Deploy-time model check
amp/test_server.py       Server tests: python -m unittest discover -s amp
amp/www/                 Prebuilt app (output of scripts/build-www.sh). This is what Cloudera AI serves.
app/                     Source of the app (React, TypeScript, Vite), identical to SE-AIdemo v9
scripts/build-www.sh     Rebuilds amp/www from app/ (needs Node 22+)
```

## Run it locally

```bash
EXPERT_BASE_URL=https://<endpoint>/v1 EXPERT_MODEL=<model-id> EXPERT_API_KEY=<token> \
CDSW_APP_PORT=8100 python3 amp/launch_app.py
# open http://127.0.0.1:8100/
```

To test without a real model, run `node app/scripts/mock-llm.mjs`. Then use `EXPERT_BASE_URL=http://127.0.0.1:5199/v1 EXPERT_MODEL=mock-model EXPERT_API_KEY=mock-key`.

## Updating the app

1. Change the code in `app/`.
2. Run `scripts/build-www.sh` and commit `app/` and `amp/www/` together.
3. In Cloudera AI, pull the latest commit in the project (or redeploy), then restart the application.

The data is illustrative. Map boundaries: geoBoundaries (OpenStreetMap contributors), ODbL.
