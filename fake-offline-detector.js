// @description Marks friends who are active while they show as offline
// @version 1.0.1
// @author 9at & Claude
// @permissions gateway
// @platform desktop
// @min-sunbird 2026.12.21

// Discord shows someone invisible as offline and tells nobody the difference. What they do still
// arrives, so typing, writing, reacting or using voice while they show as offline gives them away.
// Someone invisible who does nothing looks exactly like someone offline.

(() => {
  // Someone coming online can act before their new status arrives, so they must have been offline
  // this long before, and still be offline this long after.
  const BEFORE = 10000;
  const AFTER = 5000;
  // Discord keeps sending a member's status only while their server is open.
  const MEMBER_FRESH = 5 * 60000;
  const TICK = 15000;
  const PURPLE = 0xffb39ddb;
  const GHOST =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 28 28"><path fill="#000" fill-rule="evenodd" d="M12 2a8 8 0 0 0-8 8v11.2a.8.8 0 0 0 1.3.6L7.7 20l2 1.8a.8.8 0 0 0 1.1 0L12 20.6l1.2 1.2a.8.8 0 0 0 1.1 0l2-1.8 2.4 1.8a.8.8 0 0 0 1.3-.6V10a8 8 0 0 0-8-8ZM9 8.5a1.5 1.9 0 1 1 0 3.8 1.5 1.9 0 0 1 0-3.8Zm6 0a1.5 1.9 0 1 1 0 3.8 1.5 1.9 0 0 1 0-3.8Z"/></svg>';

  /// Who shows as what: { online, since, at, guild }, `at` when Discord last said so.
  const status = new Map();
  /// Each signed-in account's friends, by the account's id.
  const friends = new Map();
  /// READYs still waiting for their READY_SUPPLEMENTAL.
  const waiting = [];
  /// Online friends from each READY_SUPPLEMENTAL that fits no READY for sure.
  const loose = [];
  const names = new Map();
  const bots = new Set();
  const voice = new Map();
  const checking = new Set();
  /// Who was caught: { count, first, last, what }.
  const caught = new Map();
  const shown = new Set();
  const removers = {};
  let ready = false;
  /// The last thing a friend did and what came of it, for Show status.
  let lastSeen = "";
  let unloaded = false;

  const settings = phoenix.settings.define({
    members: {
      type: "switch",
      title: "Server members too",
      description: "Not only friends. Less certain, and only in the server you have open",
      default: false,
    },
    minutes: {
      type: "slider",
      title: "Keep the mark for",
      description: "Minutes since they were last active",
      min: 1,
      max: 60,
      step: 1,
      default: 10,
      onChange: () => expire(),
    },
    notify: { type: "switch", title: "Notify me", description: "When someone gets the mark", default: true },
    memberList: {
      type: "switch",
      title: "Mark in the member and DM lists",
      default: true,
      onChange: (on) => show("memberList", on),
    },
    messages: {
      type: "switch",
      title: "Mark beside names in chat",
      default: true,
      onChange: (on) => show("messages", on),
    },
    state: { type: "button", title: "Show status", onPress: () => phoenix.ui.toast(describe()) },
    clear: {
      type: "button",
      title: "Clear all marks",
      onPress() {
        caught.clear();
        expire();
        phoenix.ui.toast("All marks cleared");
      },
    },
  });

  // Statuses

  const isFriend = (user) => [...friends.values()].some((list) => list.has(user));

  function learn(user, online, guild) {
    if (!user) return;
    const now = Date.now();
    const before = status.get(user);
    status.set(user, { online, since: before?.online === online ? before.since : now, at: now, guild });
    if (online && shown.has(user)) {
      // Shown as online again, so there is nothing left to reveal.
      caught.delete(user);
      expire();
    }
  }

  function presence(entry, guild) {
    if (entry?.status) learn(entry.user?.id ?? entry.user_id, entry.status !== "offline" && entry.status !== "invisible", guild ?? entry.guild_id ?? null);
  }

  function meet(user, nick) {
    if (!user?.id) return;
    if (user.bot) bots.add(user.id);
    if (user.username) names.set(user.id, nick || user.global_name || user.username);
  }

  function showsOffline(user) {
    const known = status.get(user);
    if (!known || known.online) return null;
    if (isFriend(user)) return known;
    const fresh = Date.now() - known.at < MEMBER_FRESH && known.guild && known.guild === phoenix.here?.().guildId;
    return settings.members && fresh ? known : null;
  }

  const on = (name, handler) => {
    const event = phoenix.gateway[name];
    if (event) phoenix.on(event, (data) => data && handler(data));
    else phoenix.log.warn(`no ${name} event in this build`);
  };

  const guildIds = (data) => new Set((data.guilds ?? []).map((guild) => guild?.id).filter(Boolean));

  on("ready", (data) => {
    const account = data.user?.id;
    if (!account) return;
    data.users?.forEach((user) => meet(user));
    const list = new Set();
    for (const relation of data.relationships ?? []) {
      if (relation.type !== 1) continue;
      list.add(relation.user_id ?? relation.id);
      meet(relation.user, relation.nickname);
    }
    friends.set(account, list);
    const old = waiting.findIndex((entry) => entry.account === account);
    if (old >= 0) waiting.splice(old, 1);
    waiting.push({ account, guilds: guildIds(data) });
  });

  /// Which account a READY_SUPPLEMENTAL is for. It doesn't say, and with several signed in they
  /// can cross, so the servers they share decide.
  function claim(data) {
    if (waiting.length < 2) return waiting.pop();
    const guilds = [...guildIds(data)];
    const shared = waiting.map((entry) => guilds.filter((id) => entry.guilds.has(id)).length);
    const most = Math.max(...shared);
    if (!most || shared.indexOf(most) !== shared.lastIndexOf(most)) return undefined;
    return waiting.splice(shared.indexOf(most), 1)[0];
  }

  const idOf = (entry) => entry.user?.id ?? entry.user_id;

  /// Only friends who aren't offline are listed, so the rest of `accounts`' friends are offline.
  function settleFriends(accounts, online) {
    const listed = new Set(online.map(idOf));
    for (const account of accounts) {
      for (const user of friends.get(account) ?? []) if (!listed.has(user)) learn(user, false, null);
    }
    ready = true;
  }

  on("readySupplemental", (data) => {
    const online = data.merged_presences?.friends;
    if (Array.isArray(online)) {
      online.forEach((friend) => presence(friend));
      const entry = claim(data);
      if (entry) settleFriends([entry.account], online);
      else loose.push(online);
      // Once every account's list is in, which one belongs to whom no longer matters.
      if (loose.length && loose.length >= waiting.length) {
        settleFriends(waiting.splice(0).map((left) => left.account), loose.splice(0).flat());
      }
    }
    for (const list of data.merged_presences?.guilds ?? []) list?.forEach?.((member) => presence(member));
    for (const guild of data.guilds ?? []) guild?.voice_states?.forEach((state) => remember(state));
  });
  on("guildCreate", (data) => {
    data.presences?.forEach((entry) => presence(entry, data.id));
    data.voice_states?.forEach((state) => remember(state));
  });
  on("presenceUpdate", (data) => {
    meet(data.user);
    presence(data);
  });
  on("guildMemberListUpdate", (data) => {
    for (const op of data.ops ?? []) {
      for (const item of op.items ?? [op.item]) {
        const member = item?.member;
        if (!member) continue;
        meet(member.user, member.nick);
        presence({ user_id: member.user?.id, status: member.presence?.status }, data.guild_id);
      }
    }
  });
  on("relationshipAdd", (data) => {
    // Which account this is for isn't said; the one in front is the likely one.
    const list = friends.get(phoenix.here?.().userId);
    if (data.type === 1) list?.add(data.user?.id ?? data.id);
    meet(data.user);
  });
  on("relationshipRemove", (data) => friends.get(phoenix.here?.().userId)?.delete(data.id));

  // What people do

  const USER_MESSAGES = new Set([0, 19]); // plain and reply

  on("messageCreate", (data) => {
    if (data.webhook_id || !USER_MESSAGES.has(data.type ?? 0)) return;
    meet(data.author, data.member?.nick);
    active(data.author?.id, "Sent a message");
  });
  on("messageUpdate", (data) => {
    // Discord also sends this when it adds a link's preview, long after any edit.
    const edited = Date.parse(data.edited_timestamp ?? "");
    if (data.webhook_id || !(Math.abs(Date.now() - edited) < 15000)) return;
    meet(data.author, data.member?.nick);
    active(data.author?.id, "Edited a message");
  });
  on("typingStart", (data) => {
    meet(data.member?.user, data.member?.nick);
    active(data.user_id, "Typing");
  });
  on("messageReactionAdd", (data) => {
    meet(data.member?.user, data.member?.nick);
    active(data.user_id, "Added a reaction");
  });

  const FLAGS = ["self_mute", "self_deaf", "self_video", "self_stream"];

  /// Keeps a voice state and returns the one before it.
  function remember(state) {
    const before = voice.get(state?.user_id);
    if (!state?.user_id) return before;
    if (state.channel_id) voice.set(state.user_id, Object.fromEntries(FLAGS.map((flag) => [flag, !!state[flag]])));
    else voice.delete(state.user_id);
    return before;
  }

  on("voiceStateUpdate", (data) => {
    meet(data.member?.user, data.member?.nick);
    const before = remember(data);
    const now = voice.get(data.user_id);
    // Moderators can move and mute people, so only what they do themselves counts.
    if (!now) return;
    if (!before) active(data.user_id, "Joined voice");
    else if (FLAGS.some((flag) => before[flag] !== now[flag])) active(data.user_id, "In voice");
  });

  // Catching

  const isFront = (user) => user === phoenix.here?.().userId;

  /// Why `user` can't be caught right now, or null.
  function unfit(user) {
    const known = status.get(user);
    if (!known) return "their status isn't known yet";
    if (known.online) return "they show as online";
    if (!showsOffline(user)) return "not watched";
    if (Date.now() - known.since < BEFORE) return "they only just went offline";
    return null;
  }

  async function reveal(user, what) {
    const now = Date.now();
    if (bots.has(user) || checking.has(user)) return;
    // Someone's other account counts when it is a friend of this one.
    if (friends.has(user) && !isFriend(user)) return;
    const note = (result) => {
      if (isFriend(user) && !isFront(user)) lastSeen = `${names.get(user) ?? user}, ${what.toLowerCase()}: ${result}`;
    };
    const reason = unfit(user);
    if (reason) return note(reason);
    const { since } = status.get(user);
    checking.add(user);
    try {
      await phoenix.sleep(AFTER);
      if (unloaded) return;
      const after = status.get(user);
      if (!after || after.online || after.since !== since) return note("they came online");
      const known = caught.get(user);
      const told = !!known?.told && now - known.last < settings.minutes * 60000;
      caught.set(user, { count: (known?.count ?? 0) + 1, first: known?.first ?? now, last: now, what, told });
      note("caught");
      expire();
    } finally {
      checking.delete(user);
    }
  }

  function active(user, what) {
    if (user) reveal(user, what).catch((err) => phoenix.log.error(err?.message ?? err));
  }

  // Showing

  // The account in front knows its own status, so its mark waits until another one is in front.
  const recent = (user) => !isFront(user) && Date.now() - (caught.get(user)?.last ?? 0) < settings.minutes * 60000;

  function tell(user) {
    const entry = caught.get(user);
    if (entry.told) return;
    entry.told = true;
    if (!settings.notify) return;
    phoenix.ui.notify({ title: "Not really offline", body: `${names.get(user) ?? user}: ${entry.what.toLowerCase()} while shown as offline`, accent: PURPLE });
  }

  /// Draws the marks that came and takes off those that ran out.
  function expire() {
    for (const user of new Set([...shown, ...caught.keys()])) {
      const mark = recent(user);
      if (mark === shown.has(user)) continue;
      if (mark) {
        shown.add(user);
        tell(user);
      } else shown.delete(user);
      removers.memberList?.update?.(user);
      removers.messages?.update?.(user);
    }
  }

  const render = ({ userId }) => (shown.has(userId) ? { text: "👻", color: PURPLE, icons: [{ svg: GHOST, color: PURPLE }] } : null);

  function show(place, enabled) {
    removers[place]?.();
    delete removers[place];
    if (!enabled) return;
    const { ui } = phoenix;
    removers[place] = place === "memberList" ? ui.addMemberDecoration?.({ render }) : ui.addMessageHeaderDecoration?.({ render });
  }

  function ago(ms) {
    const minutes = Math.floor((Date.now() - ms) / 60000);
    if (minutes < 1) return "just now";
    return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
  }

  async function details(user) {
    const entry = caught.get(user);
    if (!entry) return;
    const picked = await phoenix.ui.choose({
      title: `${names.get(user) ?? user} was active while offline`,
      message: `Last: ${entry.what}, ${ago(entry.last)}\nFirst: ${ago(entry.first)}\nTimes: ${entry.count}\n\nThey were probably invisible. Replying from a phone notification can look the same.`,
      options: ["Close", { label: "Clear", danger: true }],
    });
    if (picked !== 1) return;
    caught.delete(user);
    expire();
  }

  function describe() {
    if (!ready) return "Restart Discord so it learns who is offline";
    const all = new Set([...friends.values()].flatMap((list) => [...list]));
    const offline = [...all].filter((user) => status.get(user)?.online === false).length;
    return `Watching ${offline} offline friends of ${all.size}. Marked now: ${shown.size}${lastSeen && `. Last: ${lastSeen}`}`;
  }

  phoenix.ui.addMenuAction?.({
    target: "user",
    label: "Seen while offline",
    icon: "res://ic_mana_voice_x",
    visible: (ctx) => caught.has(ctx.id),
    onPress: (ctx) => details(ctx.id).catch((err) => phoenix.log.error(err?.message ?? err)),
  });
  show("memberList", settings.memberList);
  show("messages", settings.messages);

  (async () => {
    while (!unloaded) {
      await phoenix.sleep(TICK);
      expire();
    }
  })().catch((err) => phoenix.log.error(err?.message ?? err));
  phoenix.onUnload(() => {
    unloaded = true;
  });
})();
