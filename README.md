<div align="center">

# fake-offline-detector

**A [Sunbird](https://github.com/sunbird-tools/sunbird) plugin that marks friends who are active while they show as offline.**

![Platform](https://img.shields.io/badge/platform-desktop-111)

**English** · [العربية](README.ar.md)

</div>

---

## Installation, with automatic updates

1. In Discord, open **Settings → Sunbird** and go to the plugin catalog.
2. Choose **Add Repository** and paste:
   ```
   https://raw.githubusercontent.com/DextroAmph89/fake-offline-detector/main/external.json
   ```
3. Install **fake-offline-detector** from that repository and turn it on.
4. Restart Discord, so the plugin learns who is offline.

Requires Sunbird `2026.12.21` or newer.

## How it works

Discord shows someone invisible as offline and tells nobody the difference. What they do still arrives, so a friend who types, sends or edits a message, reacts, joins voice, or changes their mic, camera or stream while they show as offline gets a 👻. Only you see it.

Right-click them and choose **Seen while offline** for what they did last, when, and how many times.

| Setting | Default | |
|---|---|---|
| Server members too | Off | Not only friends. Less certain, and only in the server you have open |
| Keep the mark for | 10 minutes | Since they were last active, from 1 to 60 |
| Notify me | On | When someone gets the mark |
| Mark in the member and DM lists | On | |
| Mark beside names in chat | On | |

**Show status** says how many offline friends it watches, and why the last active friend was or wasn't caught.

## Limits

- Someone invisible who does nothing looks exactly like someone offline.
- It only sees what happens in your servers and DMs.
- A mark is a strong hint, not proof. Replying from a phone notification can look the same.
- They must have shown as offline for 10 seconds before, and still do 5 seconds after, because a new status can arrive late.
- The mark does not show in voice channel rows. You still get the notification.

## Plugin permissions

| Permission | Why |
|---|---|
| `gateway` | See statuses, messages, typing, reactions and voice changes as Discord receives them |

It sends nothing and saves nobody's activity: marks are gone when Discord closes.

## Releasing a change

Raise `// @version` in the plugin, and the version and `sha256` in `external.json`.


## Disclaimer

Client modifications are against Discord's Terms of Service, and using one can get your account banned. Use it at your own risk. Not affiliated with Discord or Sunbird.

## Authors

Made by **9at** and **Claude**.
