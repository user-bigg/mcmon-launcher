import { describe, expect, it, vi } from 'vitest';
import card from './fixtures/card.json';
import scenes from './fixtures/scenes.json';
import servers from './fixtures/servers.json';
import {
  parseErrorBody,
  parseLive,
  parseMeta,
  parseScenes,
  parseServerCard,
  parseServerList,
  parseServerRow,
  withoutPersonal,
} from './parse';

const [first] = servers.data;

function row(patch: Record<string, unknown>): unknown {
  return { ...first, ...patch };
}

describe('server address with the port as entered and the last check', () => {
  const checked = { ip: '203.0.113.5', port: 25570, checked_at: '2026-10-14T09:00:00Z' };

  it('port null stays null, an entered 25565 stays 25565, the check is kept apart', () => {
    const srv = parseServerRow(
      row({ address: { host: 'srv.example.ru', port: null, ping: checked } }),
    );
    expect(srv).toMatchObject({
      address: { host: 'srv.example.ru', port: null },
      pingTarget: { ip: '203.0.113.5', port: 25570, checkedAt: '2026-10-14T09:00:00Z' },
    });
    const port = parseServerRow(
      row({ address: { host: 'port.example.ru', port: 25565, ping: null } }),
    );
    expect(port).toMatchObject({
      address: { host: 'port.example.ru', port: 25565 },
      pingTarget: null,
    });
  });

  it('a check in a wrong form is dropped, the row stays', () => {
    const bad = [
      { ...checked, ip: 'not-an-ip' },
      { ...checked, ip: '203.0.113.5:25570' },
      { ...checked, port: 70000 },
      { ...checked, checked_at: 'yesterday' },
      'x',
      ...[
        '127.0.0.1',
        '10.1.2.3',
        '172.20.0.5',
        '192.168.0.1',
        '169.254.10.10',
        '100.64.1.1',
        '0.0.0.0',
        '224.0.0.1',
        '::1',
        '::',
        'fd00::1',
        'fe80::1',
        'ff02::1',
        '::ffff:10.0.0.1',
      ].map((ip) => ({ ...checked, ip })),
    ];
    for (const ping of bad) {
      const parsed = parseServerRow(row({ address: { host: 'srv.example.ru', port: null, ping } }));
      expect(parsed).toMatchObject({ address: { host: 'srv.example.ru' }, pingTarget: null });
    }
    expect(
      parseServerRow(
        row({
          address: { host: 'v6.example.ru', port: null, ping: { ...checked, ip: '[2001:db8::5]' } },
        }),
      ),
    ).toMatchObject({ pingTarget: { ip: '2001:db8::5' } });
  });
});

describe('catalog', () => {
  it('parses the fixture response without losing needed fields', () => {
    const log = vi.fn();
    const list = parseServerList(servers, log);
    expect(log).not.toHaveBeenCalled();
    expect(list?.data).toHaveLength(3);
    expect(list?.topSlots.diamond[0]?.topSlot?.tier).toBe('diamond');
    expect(list?.topSlotsFree).toEqual({ diamond: 0, gold: 0 });
    expect(list?.meta).toMatchObject({ page: 1, per_page: 5, total: 184 });
    expect(list?.meta.online_total).toBeTypeOf('number');
    expect(list?.data[0]).toMatchObject({
      id: 3,
      address: { host: 'play.legacy.example', port: 25565 },
      versions: { from: '1.8', to: '26.2' },
      launch: { kind: 'direct', minecraft: '26.2' },
      access: { license: true, nick: false },
    });
    expect(
      parseServerRow(row({ access: { license: true, nick: true, elyby: true } }))?.access,
    ).toEqual({ license: true, nick: true });
  });

  it('votes_month — an integer no less than zero, missing or malformed — 0', () => {
    expect(parseServerRow(row({ votes_month: 318 }))?.votes_month).toBe(318);
    expect(parseServerRow(row({ votes_month: -4 }))?.votes_month).toBe(0);
    expect(parseServerRow(row({ votes_month: '318' }))?.votes_month).toBe(0);
    expect(parseServerRow(row({ votes_month: undefined }))?.votes_month).toBe(0);
  });

  it('weekly_trend — an integer or null with low online count, missing — null', () => {
    expect(parseServerRow(row({ weekly_trend: -12 }))?.weekly_trend).toBe(-12);
    expect(parseServerRow(row({ weekly_trend: null }))?.weekly_trend).toBeNull();
    expect(parseServerRow(row({ weekly_trend: '12%' }))?.weekly_trend).toBeNull();
    expect(parseServerRow(row({ weekly_trend: undefined }))?.weekly_trend).toBeNull();
  });

  it('down_since — ISO time or null, missing — null', () => {
    expect(parseServerRow(row({ down_since: '2026-10-03T09:15:00Z' }))?.down_since).toBe(
      '2026-10-03T09:15:00Z',
    );
    expect(parseServerRow(row({ down_since: 'вчера' }))?.down_since).toBeNull();
    expect(parseServerRow(row({}))?.down_since).toBeNull();
  });

  it('drops extra fields', () => {
    const parsed = parseServerRow(row({ secret: 'x', admin_email: 'a@b.c' }));
    expect(parsed).not.toHaveProperty('secret');
    expect(parsed).not.toHaveProperty('admin_email');
  });

  it('versions: null and max_players: null — valid values, not an error', () => {
    const parsed = parseServerRow(row({ versions: null, max_players: null }));
    expect(parsed?.versions).toBeNull();
    expect(parsed?.max_players).toBeNull();
  });

  it('a malformed entry is skipped with a log, the rest remain', () => {
    const log = vi.fn();
    const broken = {
      ...servers,
      data: [first, { id: 'x' }, row({ id: 5, address: { host: 'bad host', port: 1 } }), null],
    };
    const list = parseServerList(broken, log);
    expect(list?.data.map((item) => item.id)).toEqual([3]);
    expect(log).toHaveBeenCalledTimes(3);
  });

  it('launch.skins is kept as a boolean and left out when the site does not send one', () => {
    const direct = { kind: 'direct', minecraft: '26.2' };
    expect(parseServerRow(row({ launch: { ...direct, skins: false } }))?.launch).toEqual({
      ...direct,
      skins: false,
    });
    expect(parseServerRow(row({ launch: { ...direct, skins: true } }))?.launch).toEqual({
      ...direct,
      skins: true,
    });
    expect(parseServerRow(row({ launch: { ...direct, skins: 'no' } }))?.launch).toEqual(direct);
    expect(parseServerRow(row({ launch: direct }))?.launch).toEqual(direct);
    expect(parseServerRow(row({ launch: { kind: 'none', skins: false } }))?.launch).toEqual({
      kind: 'none',
    });
  });

  it('launch.modpack is kept as a boolean only for a direct launch', () => {
    const direct = { kind: 'direct', minecraft: '26.2' };
    expect(
      parseServerRow(row({ launch: { ...direct, skins: false, modpack: true } }))?.launch,
    ).toEqual({ ...direct, skins: false, modpack: true });
    expect(parseServerRow(row({ launch: { ...direct, modpack: 'yes' } }))?.launch).toEqual(direct);
    expect(parseServerRow(row({ launch: { kind: 'none', modpack: true } }))?.launch).toEqual({
      kind: 'none',
    });
  });

  it('launch.launcher_only is set only by a boolean true of a direct launch', () => {
    const direct = { kind: 'direct', minecraft: '26.2' };
    const launchOf = (value: Record<string, unknown>): unknown =>
      parseServerRow(row({ launch: value }))?.launch;
    expect(launchOf({ ...direct, launcher_only: true })).toEqual({ ...direct, launcherOnly: true });
    for (const flag of [false, 'true', 1, null]) {
      expect(launchOf({ ...direct, launcher_only: flag })).toEqual(direct);
    }
    expect(
      launchOf({
        kind: 'own_launcher',
        url: 'https://example.ru/l',
        label: 'L',
        launcher_only: true,
      }),
    ).toEqual({ kind: 'own_launcher', url: 'https://example.ru/l', label: 'L' });
    expect(launchOf({ kind: 'none', launcher_only: true })).toEqual({ kind: 'none' });
  });

  it('launch.mods keeps the lists of a direct launch, a missing list is empty', () => {
    const direct = { kind: 'direct', minecraft: '1.21.11' };
    const launchOf = (value: Record<string, unknown>): unknown =>
      parseServerRow(row({ launch: { ...direct, ...value } }))?.launch;
    expect(
      launchOf({ mods: { required: ['simple-voice-chat'], forbidden: ['xaeros-minimap'] } }),
    ).toEqual({
      ...direct,
      mods: { required: ['simple-voice-chat'], optional: [], forbidden: ['xaeros-minimap'] },
    });
    expect(launchOf({ mods: {} })).toEqual(direct);
    expect(launchOf({ modpack: true, mods: { required: ['simple-voice-chat'] } })).toEqual({
      ...direct,
      modpack: true,
    });
    expect(
      parseServerRow(row({ launch: { kind: 'none', mods: { required: ['simple-voice-chat'] } } }))
        ?.launch,
    ).toEqual({ kind: 'none' });
  });

  it('a bad slug in optional or forbidden is dropped, in required it stays as a mod nobody has', () => {
    const direct = { kind: 'direct', minecraft: '1.21.11' };
    const launchOf = (value: Record<string, unknown>): unknown =>
      parseServerRow(row({ launch: { ...direct, ...value } }))?.launch;
    expect(
      launchOf({
        mods: {
          required: ['Voice', 'voice.chat', 5, 'simple-voice-chat', 'con'],
          optional: ['emotecraft', 'emotecraft', '../x', 'Bad', 5],
          forbidden: ['nul', 'xaeros-minimap'],
        },
      }),
    ).toEqual({
      ...direct,
      mods: {
        required: ['', 'simple-voice-chat'],
        optional: ['emotecraft'],
        forbidden: ['xaeros-minimap'],
      },
    });
  });

  it('a list that cannot be read or is too long makes the mods of the server unknown', () => {
    const direct = { kind: 'direct', minecraft: '1.21.11' };
    const launchOf = (value: Record<string, unknown>): unknown =>
      parseServerRow(row({ launch: { ...direct, ...value } }))?.launch;
    const many = Array.from({ length: 257 }, (_, index) => `mod-${String(index)}`);
    for (const mods of [
      ['simple-voice-chat'],
      'simple-voice-chat',
      { required: 'simple-voice-chat' },
      { forbidden: { a: 1 } },
      { forbidden: many },
      { optional: many },
    ]) {
      expect(launchOf({ mods })).toEqual({ ...direct, modsUnreadable: true });
    }
    const ceiling = Array.from({ length: 256 }, (_, index) => `mod-${String(index)}`);
    expect(launchOf({ mods: { forbidden: ceiling } })).toMatchObject({
      mods: { forbidden: ceiling },
    });
  });

  it('links only https, a malformed launch becomes none', () => {
    const parsed = parseServerRow(
      row({
        icon_url: 'javascript:alert(1)',
        site_url: 'http://mc-mon.ru/x',
        launch: { kind: 'own_launcher', url: 'http://evil.example/', label: 'X' },
      }),
    );
    expect(parsed?.icon_url).toBeNull();
    expect(parsed?.site_url).toBe('');
    expect(parsed?.launch).toEqual({ kind: 'none' });
  });

  it("a server's own launcher is accepted over https", () => {
    const parsed = parseServerRow(
      row({ launch: { kind: 'own_launcher', url: 'https://example.ru/l', label: 'Лаунчер' } }),
    );
    expect(parsed?.launch).toEqual({
      kind: 'own_launcher',
      url: 'https://example.ru/l',
      label: 'Лаунчер',
    });
  });

  it('a top slot keeps only its tier, without advertiser name or erid', () => {
    const parsed = parseServerRow(
      row({ top_slot: { tier: 'gold', advertiser: 'ООО Ромашка', erid: '2SDnjeXYZ' } }),
    );
    expect(parsed?.topSlot).toEqual({ tier: 'gold' });
  });

  it('not a list — null', () => {
    expect(parseServerList({ data: 'x' }, vi.fn())).toBeNull();
    expect(parseServerList(null, vi.fn())).toBeNull();
  });
});

describe('card and live', () => {
  it('fixture card', () => {
    const parsed = parseServerCard(card);
    expect(parsed?.rules_md).toBeNull();
    expect(parsed?.links).toEqual({
      site: 'https://legacy.example',
      discord: 'https://discord.gg/example',
      telegram: 'https://t.me/example',
      vk: 'https://vk.com/example',
      youtube: 'https://youtube.com/@example',
    });
    expect(parsed?.chart_24h).toHaveLength(3);
    expect(parsed?.uptime_90d).toBeCloseTo(0.9937);
    expect(parsed?.votes).toEqual({ month: 118, today: 13 });
  });

  it('card without optional fields', () => {
    const parsed = parseServerCard({
      ...first,
      peak_24h: null,
      last_outage: null,
      chart_24h: [{}],
    });
    expect(parsed?.peak_24h).toBeNull();
    expect(parsed?.chart_24h).toEqual([]);
    expect(parsed?.description_md).toBe('');
  });

  it('live', () => {
    expect(parseLive({ online: 1518, max: 9999, up: true, at: '2026-10-03T05:55:00Z' }, 3)).toEqual(
      { id: 3, online: 1518, max: 9999, up: true, at: '2026-10-03T05:55:00Z' },
    );
    expect(parseLive({ online: 1, max: null, up: false, at: '2026-10-03T05:55:00Z' }, 3)?.max).toBe(
      null,
    );
    expect(parseLive({ online: -1, up: true, at: 'вчера' }, 3)).toBeNull();
  });
});

describe('meta and errors', () => {
  it('site links are only the known ones and https', () => {
    expect(
      parseMeta({
        links: { terms: 'https://mc-mon.ru/terms', privacy: 'http://x/', evil: 'https://e/' },
      }),
    ).toEqual({ links: { terms: 'https://mc-mon.ru/terms' }, connect: null, reportReasons: [] });
  });

  it('code repository and tracker — optional meta links', () => {
    expect(
      parseMeta({
        links: { source: 'https://git.example/launcher', issues: 'http://git.example/issues' },
      }),
    ).toEqual({
      links: { source: 'https://git.example/launcher' },
      connect: null,
      reportReasons: [],
    });
  });

  it('sign-in methods — site page from meta, https only', () => {
    expect(parseMeta({ links: { logins: 'https://mc-mon.ru/settings/logins' } })?.links).toEqual({
      logins: 'https://mc-mon.ru/settings/logins',
    });
    expect(parseMeta({ links: { logins: 'http://mc-mon.ru/settings/logins' } })?.links).toEqual({});
  });

  it('adding a server — site page from meta, https only', () => {
    expect(parseMeta({ links: { add_server: 'https://mc-mon.ru/add' } })?.links).toEqual({
      add_server: 'https://mc-mon.ru/add',
    });
    expect(parseMeta({ links: { add_server: 'http://mc-mon.ru/add' } })?.links).toEqual({});
  });

  it('launcher connection page — separate from links, https only', () => {
    expect(parseMeta({ links: { connect: 'https://mc-mon.ru/launcher/connect' } })).toEqual({
      links: {},
      connect: 'https://mc-mon.ru/launcher/connect',
      reportReasons: [],
    });
    expect(parseMeta({ links: { connect: 'http://mc-mon.ru/launcher/connect' } })).toEqual({
      links: {},
      connect: null,
      reportReasons: [],
    });
  });

  it('report reasons: site order, an unknown code is accepted, malformed ones are dropped', () => {
    const meta = parseMeta({
      links: {},
      report_reasons: [
        { code: 'donation_fraud', label: 'Обман с донатом' },
        { code: 'wrong_address', label: 'Адрес ведёт на другой сервер' },
        { code: 'cheats_allowed', label: 'Читы не запрещены' },
        { code: 'Bad-Code', label: 'Кривой код' },
        { code: 'forbidden', label: '' },
        { code: 'donation_fraud', label: 'Повтор' },
        { code: 'fake_stats' },
        'other',
        { code: 'other', label: 'Другое' },
      ],
    });
    expect(meta?.reportReasons).toEqual([
      { code: 'donation_fraud', label: 'Обман с донатом' },
      { code: 'wrong_address', label: 'Адрес ведёт на другой сервер' },
      { code: 'cheats_allowed', label: 'Читы не запрещены' },
      { code: 'other', label: 'Другое' },
    ]);
    expect(parseMeta({ links: {}, report_reasons: 'other' })?.reportReasons).toEqual([]);
  });

  it("card: a guest's report — null, a signed-in user gets my_report and can_report", () => {
    expect(parseServerCard(card)?.report).toBeNull();
    expect(parseServerCard({ ...card, my_report: null, can_report: true })?.report).toEqual({
      mine: null,
      allowed: true,
    });
    expect(
      parseServerCard({
        ...card,
        my_report: { at: '2026-10-01T09:30:00.000Z' },
        can_report: true,
      })?.report,
    ).toEqual({ mine: { at: '2026-10-01T09:30:00Z' }, allowed: true });
    expect(parseServerCard({ ...card, my_report: null, can_report: false })?.report).toEqual({
      mine: null,
      allowed: false,
    });
    expect(
      parseServerCard({ ...card, my_report: { at: 'вчера' }, can_report: 'yes' })?.report,
    ).toEqual({ mine: null, allowed: false });
    const personal = { ...card, my_report: { at: '2026-10-01T09:30:00Z' }, can_report: true };
    expect(withoutPersonal(personal)).not.toHaveProperty('my_report');
    expect(withoutPersonal(personal)).not.toHaveProperty('can_report');
    expect(parseServerCard(withoutPersonal(personal))?.report).toBeNull();
  });

  it('card: my_vote only when it arrived, cached without it', () => {
    const voted = { ...card, my_vote: { can_vote_at: '2026-10-04T09:00:00Z' } };
    expect(parseServerCard(voted)?.my_vote).toEqual({ can_vote_at: '2026-10-04T09:00:00Z' });
    expect(parseServerCard({ ...card, my_vote: { can_vote_at: null } })?.my_vote).toEqual({
      can_vote_at: null,
    });
    expect(parseServerCard(card)).not.toHaveProperty('my_vote');
    for (const broken of ['soon', 5, '2026-13-40T00:00:00Z']) {
      expect(parseServerCard({ ...card, my_vote: { can_vote_at: broken } })).not.toHaveProperty(
        'my_vote',
      );
    }
    expect(withoutPersonal(voted)).not.toHaveProperty('my_vote');
    expect(withoutPersonal(voted)).toMatchObject({ id: card.id });
  });

  it('error body', () => {
    expect(parseErrorBody({ error: { code: 'server_not_found', message: 'нет' } })).toEqual({
      code: 'server_not_found',
      message: 'нет',
    });
    expect(parseErrorBody({ message: 'Laravel', exception: 'x' })).toBeNull();
  });
});

describe('scenes', () => {
  it('fixture manifest: layers without a URL go to the renderer, URLs stay in main', () => {
    const parsed = parseScenes(scenes, vi.fn());
    expect(parsed?.map((item) => item.scene.key)).toEqual([
      'pulse21',
      'taiga',
      'castlefireworks',
      'lighthouse',
    ]);
    const taiga = parsed?.find((item) => item.scene.key === 'taiga');
    expect(taiga?.scene.layers.day[0]).toEqual({ name: 'sky', depth: 0 });
    expect(taiga?.scene.in_library).toBe(true);
    expect(taiga?.sources.layers.day.sky).toMatch(/^https:\/\/mc-mon\.ru\/images\/landscapes\//);
    expect(taiga?.sources.thumbs.night).toMatch(/^https:\/\//);
    const holiday = parsed?.find((item) => item.scene.key === 'castlefireworks')?.scene;
    expect(holiday).toMatchObject({ purpose: 'holiday', dates: { from: '12-31', to: '01-01' } });
    expect(holiday?.priority).toBeTypeOf('number');
    expect(parsed?.find((item) => item.scene.key === 'pulse21')?.scene.hour).toBe(21);
    expect(parsed?.find((item) => item.scene.key === 'lighthouse')?.scene.moods).toEqual([
      'welcome',
      'night',
    ]);
  });

  it('the studio scene is accepted, an unknown purpose is skipped', () => {
    const [taiga] = scenes.filter((item) => item.key === 'taiga');
    const parsed = parseScenes(
      [
        { ...taiga, key: 'auroraspire', purpose: 'studio', in_library: false },
        { ...taiga, key: 'mystery', purpose: 'unknown-kind' },
      ],
      vi.fn(),
    );
    expect(parsed?.map((item) => item.scene.key)).toEqual(['auroraspire']);
    expect(parsed?.[0]?.scene.in_library).toBe(false);
  });

  it('unknown layer keys are ignored, anim without a string type is dropped', () => {
    const [pulse] = scenes.filter((item) => item.key === 'pulse21');
    const broken = { __PHP_Incomplete_Class_Name: 'App\\Scenes\\Anim' };
    const layers = pulse?.layers.day.map((item) => ({
      ...item,
      __PHP_Incomplete_Class_Name: 'App\\Scenes\\Layer',
      anim: broken,
    }));
    const parsed = parseScenes(
      [{ ...pulse, layers: { day: layers, sunset: layers, night: layers } }],
      vi.fn(),
    );
    expect(parsed?.[0]?.scene.hour).toBe(21);
    expect(parsed?.[0]?.scene.layers.day).toHaveLength(layers?.length ?? 0);
    expect(parsed?.[0]?.scene.layers.day.every((item) => item.anim === undefined)).toBe(true);
    expect(Object.keys(parsed?.[0]?.scene.layers.day[0] ?? {})).toEqual(['name', 'depth']);
  });

  it('hour window for a holiday', () => {
    const [holiday] = scenes.filter((item) => item.key === 'castlefireworks');
    const parsed = parseScenes([{ ...holiday, time: { from: '18:00', to: '06:00' } }], vi.fn());
    expect(parsed?.[0]?.scene.time).toEqual({ from: '18:00', to: '06:00' });
    const bad = parseScenes([{ ...holiday, time: { from: '25:00', to: '06:00' } }], vi.fn());
    expect(bad?.[0]?.scene.time).toBeUndefined();
  });

  it('layer animation from the manifest reaches the renderer', () => {
    const pulse = parseScenes(scenes, vi.fn())?.find((item) => item.scene.key === 'pulse21');
    expect(pulse?.scene.layers.day.find((item) => item.name === 'lamp')).toEqual({
      name: 'lamp',
      depth: 0.45,
      anim: { type: 'pulse', dur: 3, delay: 0, amp: 2, dir: 1, still: 1 },
    });
    expect(pulse?.scene.layers.day.find((item) => item.name === 'ground')?.anim).toBeUndefined();
  });

  function withAnim(anim: unknown): unknown {
    const [taiga] = scenes.filter((item) => item.key === 'taiga');
    const day = [
      { name: 'sky', depth: 0, url: 'https://mc-mon.ru/images/landscapes/t/sky.png' },
      { name: 'rain', depth: 1, url: 'https://mc-mon.ru/images/landscapes/t/rain.png', anim },
    ];
    return { ...taiga, layers: { day, sunset: day, night: day } };
  }

  function rainAnim(anim: unknown): unknown {
    const parsed = parseScenes([withAnim(anim)], vi.fn());
    expect(parsed?.[0]?.scene.layers.day.map((item) => item.name)).toEqual(['sky', 'rain']);
    return parsed?.[0]?.scene.layers.day[1]?.anim;
  }

  it('animation has default optional fields, steps is taken from the site', () => {
    expect(rainAnim({ type: 'fall', dur: 0.8 })).toEqual({
      type: 'fall',
      dur: 0.8,
      delay: 0,
      amp: 2,
      dir: 1,
      still: 1,
    });
    expect(
      rainAnim({ type: 'drift', dur: 90, delay: -4, amp: 0, dir: -1, still: 0, steps: 384 }),
    ).toEqual({ type: 'drift', dur: 90, delay: -4, amp: 0, dir: -1, still: 0, steps: 384 });
    expect(rainAnim({ type: 'twinkle', dur: 2, steps: 0 })).not.toHaveProperty('steps');
  });

  it.each(['launch', 'liftoff', 'ignite', 'quarter', 'puff', 'shed'])(
    'animation type %s is kept as it is',
    (type) => {
      expect(rainAnim({ type, dur: 12, still: 0 })).toMatchObject({ type, dur: 12, still: 0 });
    },
  );

  it('unknown animation type — a still frame', () => {
    expect(rainAnim({ type: 'wobble', dur: 2, still: 0.4 })).toEqual({
      type: 'still',
      dur: 0,
      delay: 0,
      amp: 2,
      dir: 1,
      still: 0.4,
    });
  });

  it.each([
    ['not an object', 'fall'],
    ['still outside 0…1', { type: 'pulse', dur: 3, still: 2 }],
  ])('a broken animation (%s) is dropped, the layer and scene stay', (_case, anim) => {
    expect(rainAnim(anim)).toBeUndefined();
  });

  it.each([
    ['no duration', { type: 'fall', still: 0 }],
    ['zero duration', { type: 'fall', dur: 0, still: 0 }],
    ['flashes faster than 0.2 s', { type: 'flash', dur: 0.001, still: 0 }],
    ['bad direction', { type: 'drift', dur: 4, dir: 2, still: 0 }],
    ['fractional steps', { type: 'fall', dur: 3, steps: 1.5, still: 0 }],
    ['a string for the delay', { type: 'bob', dur: 1, delay: '1s', still: 0 }],
  ])('a broken animation (%s) becomes a still frame with its own still', (_case, anim) => {
    expect(rainAnim(anim)).toEqual({
      type: 'still',
      dur: 0,
      delay: 0,
      amp: 2,
      dir: 1,
      still: 0,
    });
  });

  it('a duration of 0.2 s is still an animation', () => {
    expect(rainAnim({ type: 'flash', dur: 0.2 })).toMatchObject({ type: 'flash', dur: 0.2 });
  });

  const beastPath = [
    [0, -16, 0, 0],
    [0.4, -16, 0, 7],
    [0.6, 5, 0, 0],
    [0.62455, 7, -4, 0],
    [1, -16, 0, 0],
  ];
  const beastShown = [
    [0, 1],
    [0.4, 0.5],
    [1, 1],
  ];

  function trackAnim(track: unknown): unknown {
    return rainAnim({ type: 'track', dur: 2, delay: 0, amp: 2, dir: 1, still: 0, steps: 0, track });
  }

  it('the track of a layer reaches the renderer, a rounded gap of 0.049 s included', () => {
    const track = { path: beastPath, shown: beastShown };
    expect(trackAnim(track)).toEqual({
      type: 'track',
      dur: 2,
      delay: 0,
      amp: 2,
      dir: 1,
      still: 0,
      track,
    });
    expect(trackAnim({ path: beastPath })).toMatchObject({ track: { path: beastPath } });
    expect(rainAnim({ type: 'pulse', dur: 3, track })).not.toHaveProperty('track');
  });

  it.each([
    ['no track', undefined],
    ['one point', { path: [[0, 0, 0, 0]] }],
    ['too many points', { path: Array.from({ length: 129 }, (_, at) => [at / 128, 0, 0, 0]) }],
    [
      'does not start at 0',
      {
        path: [
          [0.1, 0, 0, 0],
          [1, 0, 0, 0],
        ],
      },
    ],
    [
      'does not end at 1',
      {
        path: [
          [0, 0, 0, 0],
          [0.9, 0, 0, 0],
        ],
      },
    ],
    [
      'shares go back',
      {
        path: [
          [0, 0, 0, 0],
          [0.6, 1, 0, 0],
          [0.3, 2, 0, 0],
          [1, 0, 0, 0],
        ],
      },
    ],
    [
      'points too close',
      {
        path: [
          [0, 0, 0, 0],
          [0.02, 1, 0, 0],
          [1, 0, 0, 0],
        ],
      },
    ],
    [
      'columns do not close',
      {
        path: [
          [0, 0, 0, 0],
          [1, 5, 0, 0],
        ],
      },
    ],
    [
      'rows do not close',
      {
        path: [
          [0, 0, 0, 0],
          [1, 0, 5, 0],
        ],
      },
    ],
    [
      'a fractional shift',
      {
        path: [
          [0, 0, 0, 0],
          [0.5, 1.5, 0, 0],
          [1, 0, 0, 0],
        ],
      },
    ],
    [
      'outside the frame',
      {
        path: [
          [0, 0, 0, 0],
          [0.5, 0, 177, 0],
          [1, 0, 0, 0],
        ],
      },
    ],
    [
      'columns between pixels',
      {
        path: [
          [0, 0, 0, 3],
          [0.5, 4, 0, 0],
          [1, 0, 0, 0],
        ],
      },
    ],
    [
      'rows between pixels',
      {
        path: [
          [0, 0, 0, 3],
          [0.5, 3, 4, 0],
          [1, 0, 0, 0],
        ],
      },
    ],
    [
      'steps after the last point',
      {
        path: [
          [0, 0, 0, 0],
          [1, 0, 0, 2],
        ],
      },
    ],
    [
      'CSS in place of a number',
      {
        path: [
          [0, 'url(x)', 0, 0],
          [1, 'url(x)', 0, 0],
        ],
      },
    ],
    [
      'an extra number in a point',
      {
        path: [
          [0, 0, 0, 0, 0],
          [1, 0, 0, 0, 0],
        ],
      },
    ],
    [
      'opacity above 1',
      {
        path: beastPath,
        shown: [
          [0, 2],
          [1, 2],
        ],
      },
    ],
    [
      'opacity does not close',
      {
        path: beastPath,
        shown: [
          [0, 1],
          [1, 0],
        ],
      },
    ],
    [
      'a flicker',
      {
        path: beastPath,
        shown: [
          [0, 1],
          [0.5, 0],
          [0.51, 1],
          [1, 1],
        ],
      },
    ],
  ])('a broken track (%s) becomes a still frame with its own still', (_case, track) => {
    expect(trackAnim(track)).toMatchObject({ type: 'still', still: 0 });
    expect(trackAnim(track)).not.toHaveProperty('track');
  });

  describe('layers that watch the pointer', () => {
    const look = { at: [204, 151], reach: [1.2, -0.7], range: [90, 60] };
    const near = { at: [84, 146], radius: 62 };

    function layerOf(patch: Record<string, unknown>): unknown {
      const [taiga] = scenes.filter((item) => item.key === 'taiga');
      const day = [{ ...taiga?.layers.day[0], anim: undefined, ...patch }];
      const parsed = parseScenes([{ ...taiga, layers: { day, sunset: day, night: day } }], vi.fn());
      return parsed?.[0]?.scene.layers.day[0];
    }

    it('look and near reach the renderer', () => {
      expect(layerOf({ look, near })).toEqual({ name: 'sky', depth: 0, look, near });
    });

    it('the limits themselves are allowed', () => {
      const widest = { at: [384, 176], reach: [-384, -176], range: [1, 1000] };
      const farthest = { at: [0, 0], radius: 1000 };
      expect(layerOf({ look: widest, near: farthest })).toMatchObject({
        look: widest,
        near: farthest,
      });
    });

    it.each<[string, Record<string, unknown>]>([
      ['null', { look: null, near: null }],
      ['a word', { look: 'mouse', near: 'mouse' }],
      ['a negative point', { look: { ...look, at: [-1, 0] }, near: { ...near, at: [0, -1] } }],
      ['a range too wide', { look: { ...look, range: [90, 1001] } }],
      ['a radius too wide', { near: { ...near, radius: 1001 } }],
      ['no range', { look: { ...look, range: undefined } }],
      ['a zero range', { look: { ...look, range: [0, 60] } }],
      ['a reach past the frame', { look: { ...look, reach: [385, 0] } }],
      ['a point past the frame', { look: { ...look, at: [204, 177] } }],
      ['three numbers', { look: { ...look, at: [1, 2, 3] } }],
      ['a zero radius', { near: { ...near, radius: 0 } }],
      ['a radius in words', { near: { ...near, radius: '62' } }],
    ])('%s leaves the layer without the field', (_case, patch) => {
      expect(layerOf(patch)).toEqual({ name: 'sky', depth: 0 });
    });
  });

  describe('tap', () => {
    const url = 'https://mc-mon.ru/images/landscapes/taiga-day/part.png';
    const anim = {
      type: 'track',
      dur: 1,
      delay: 0,
      still: 0,
      track: {
        path: [
          [0, 0, 0, 0],
          [1, 0, 0, 0],
        ],
      },
    };
    const toss = { floor: 163, goal: 238, speed: 40, gravity: 400 };
    const burst = { name: 'chips', depth: 1, url, after: 'sky', role: 'burst', at: [10, 20], anim };
    const item = { name: 'ore', depth: 1, url, after: 'sky', role: 'item', at: [5, 6] };
    const react = { name: 'smoke', depth: 1, url, after: 'sky', role: 'react', on: [5], anim };
    const lit = { name: 'gauge', depth: 1, url, after: 'sky', role: 'lit', on: [1, 2] };
    const parts = [burst, item, react, lit];

    function tapOf(items: unknown[], patch: Record<string, unknown> = {}): unknown {
      const [taiga] = scenes.filter((one) => one.key === 'taiga');
      const tap = { steps: 5, toss, layers: { day: items, sunset: items, night: items }, ...patch };
      const log = vi.fn();
      const [parsed] = parseScenes([{ ...taiga, tap }], log) ?? [];
      expect(parsed?.scene.key).toBe('taiga');
      expect(log).toHaveBeenCalledTimes(parsed?.scene.tap === undefined ? 1 : 0);
      expect(parsed?.sources.tap === undefined).toBe(parsed?.scene.tap === undefined);
      return parsed?.scene.tap;
    }

    it('reaches the renderer without addresses', () => {
      expect(tapOf(parts)).toMatchObject({
        steps: 5,
        toss,
        layers: {
          day: [
            { name: 'chips', role: 'burst', at: [10, 20] },
            { name: 'ore', role: 'item', at: [5, 6] },
            { name: 'smoke', role: 'react', on: [5] },
            { name: 'gauge', role: 'lit', on: [1, 2] },
          ],
        },
      });
      expect(JSON.stringify(tapOf(parts))).not.toContain('https:');
    });

    const zones = [{ layer: 'sky', box: [300, 100, 84, 76] }];
    const zoned = { steps: 1, toss: null, zones };

    it('a layer of a zone lives by the zone, its on is for launchers without zones', () => {
      const items = [burst, { ...react, zone: 'sky', on: [9] }, { ...lit, on: [1] }];
      const tap = tapOf(items, zoned);
      expect(tap).toMatchObject({ zones, layers: { day: [{}, { zone: 'sky' }, { on: [1] }] } });
      expect(tap).not.toHaveProperty('layers.day.1.on');
    });

    it.each<[string, unknown[], Record<string, unknown>]>([
      ['a zone of an unknown layer', [burst], { ...zoned, zones: [{ ...zones[0], layer: 'x' }] }],
      ['a repeated zone', [burst], { ...zoned, steps: 2, zones: [...zones, ...zones] }],
      [
        'a box past the edge',
        [burst],
        { ...zoned, zones: [{ layer: 'sky', box: [301, 0, 84, 1] }] },
      ],
      [
        'a box below the edge',
        [burst],
        { ...zoned, zones: [{ layer: 'sky', box: [0, 101, 1, 76] }] },
      ],
      [
        'a fraction in a box',
        [burst],
        { ...zoned, zones: [{ layer: 'sky', box: [0.5, 0, 1, 1] }] },
      ],
      ['an empty box', [burst], { ...zoned, zones: [{ layer: 'sky', box: [0, 0, 0, 1] }] }],
      ['more steps than zones', [burst], { ...zoned, steps: 2 }],
      ['zones with a toss', [burst, item], { ...zoned, toss }],
      ['a layer of an unknown zone', [{ ...react, zone: 'x' }], zoned],
      ['a layer of a zone without zones', [{ ...react, zone: 'sky' }], { toss: null }],
    ])('%s drops the whole tap', (_case, items, patch) => {
      expect(tapOf(items, patch)).toBeUndefined();
    });

    it('a queue of answers reaches the renderer', () => {
      const queue = { ...zones[0], turns: 4, random: true, swap: 0.42 };
      const items = [
        { ...lit, zone: 'sky', turn: [1, 4] },
        { ...react, zone: 'sky' },
      ];
      const tap = tapOf(items, { ...zoned, zones: [queue] });
      expect(tap).toMatchObject({ zones: [queue], layers: { day: [{ turn: [1, 4] }, {}] } });
      expect(tap).not.toHaveProperty('layers.day.1.turn');
    });

    it.each<[string, Record<string, unknown>, unknown?]>([
      ['no turns at all', { turns: 0 }],
      ['a fraction of a turn', { turns: 1.5 }],
      ['a swap before the click', { swap: -1 }],
      ['a random that is not a yes or no', { turns: 2, random: 'yes' }],
      ['too many turns', { turns: 101 }],
      ['a swap past an hour', { swap: 3601 }],
      ['a turn past the last', { turns: 2 }, [3]],
      ['a turn of a zone without turns', {}, [2]],
      ['an empty list of turns', { turns: 2 }, []],
    ])('%s drops the whole tap', (_case, patch, turn) => {
      const items = [{ ...lit, zone: 'sky', turn }];
      expect(tapOf(items, { ...zoned, zones: [{ ...zones[0], ...patch }] })).toBeUndefined();
    });

    it('a zone needs its layer at every time of day', () => {
      const [taiga] = scenes.filter((one) => one.key === 'taiga');
      const isle = { name: 'isle', depth: 1, url };
      const tapWith = (withoutIsle: string[]): unknown => {
        const drawn = Object.fromEntries(
          Object.entries(taiga?.layers ?? {}).map(([time, items]) => [
            time,
            withoutIsle.includes(time) ? items : [...items, isle],
          ]),
        );
        const tap = {
          ...zoned,
          zones: [{ ...zones[0], layer: 'isle' }],
          layers: { day: [burst], sunset: [burst], night: [burst] },
        };
        return parseScenes([{ ...taiga, layers: drawn, tap }], vi.fn())?.[0]?.scene.tap;
      };
      expect(tapWith([])).toBeDefined();
      expect(tapWith(['night'])).toBeUndefined();
    });

    it('a layer with an unknown role is skipped alone', () => {
      expect(tapOf([...parts, { ...lit, name: 'later', role: 'spin' }])).toEqual(tapOf(parts));
    });

    it.each<[string, unknown[], Record<string, unknown>?]>([
      ['a name of an ordinary layer', [...parts, { ...lit, name: 'sky' }]],
      ['a repeated name', [...parts, lit]],
      ['after an unknown layer', [...parts, { ...lit, name: 'x', after: 'nowhere' }]],
      ['a burst without at', [item, { ...burst, at: undefined }]],
      ['an item without at', [{ ...item, at: undefined }]],
      ['a delayed burst', [item, { ...burst, anim: { ...anim, delay: 1 } }]],
      ['a react that is not a track', [item, { ...react, anim: { type: 'pulse', dur: 1 } }]],
      ['a step past the last', [item, { ...lit, on: [6] }]],
      ['an item without toss', parts, { toss: null }],
      ['toss without an item', [burst, react]],
      ['no gravity', parts, { toss: { ...toss, gravity: undefined } }],
      ['zero speed', parts, { toss: { ...toss, speed: 0 } }],
      ['gravity too weak to ever land', parts, { toss: { ...toss, gravity: 1e-310 } }],
      ['no steps', parts, { steps: 0 }],
      [
        'too many layers',
        [item, ...Array.from({ length: 32 }, (_, at) => ({ ...lit, name: `l${String(at)}` }))],
      ],
    ])('%s drops the whole tap and keeps the scene', (_case, items, patch) => {
      expect(tapOf(items, patch)).toBeUndefined();
    });
  });

  it('a scene without a sky, with a broken layer, or a repeated key is skipped', () => {
    const log = vi.fn();
    const [taiga] = scenes.filter((item) => item.key === 'taiga');
    const broken = [
      taiga,
      taiga,
      { ...taiga, key: 'nosky', skies: { day: 'red' } },
      { ...taiga, key: 'badlayer', layers: { day: [], sunset: [], night: [] } },
      { ...taiga, key: '../etc' },
    ];
    expect(parseScenes(broken, log)?.map((item) => item.scene.key)).toEqual(['taiga']);
    expect(log).toHaveBeenCalledTimes(4);
  });
});
