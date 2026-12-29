import { Screen } from '@peer/engine';
import { type Character, ID, type Traits } from '../../protocol.ts';
import { Backend, listGames } from './backend.ts';
import { Draft, freeId, isSame, kindOf } from './draft.ts';
import { latestOnly } from './latest.ts';
import { element, labelOf, Sheet } from './sheet.ts';
import { type Shot, Studio } from './studio.ts';

function find<T extends HTMLElement>(selector: string, type: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`The page has no ${selector}`);
  return found;
}
const button = (id: string) => find(`#${id}`, HTMLButtonElement);
const canvas = find('#scene', HTMLCanvasElement);
const status = find('#status', HTMLElement);
const people = find('#people', HTMLElement);
const nameInput = find('#name', HTMLInputElement);
const idInput = find('#id', HTMLInputElement);
const clipSelect = find('#clip', HTMLSelectElement);
const gameSelect = find('#games select', HTMLSelectElement);

function say(text: string, isBad = false): void {
  status.textContent = text;
  status.classList.toggle('bad', isBad);
}
const complain = (error: unknown) =>
  say(error instanceof Error ? error.message : String(error), true);

async function start(): Promise<void> {
  const games = await listGames();
  const wanted = new URLSearchParams(location.search).get('game');
  const game = games.find((name) => name === wanted) ?? games[0];
  if (!game) throw new Error('No game has an assets/cast.json yet.');
  gameSelect.append(...games.map((name) => element('option', { value: name, textContent: name })));
  gameSelect.value = game;
  gameSelect.addEventListener('change', () => {
    location.search = new URLSearchParams({ game: gameSelect.value }).toString();
  });

  say('Starting Blender…');
  const backend = new Backend(game);
  const [cast, generator] = await Promise.all([backend.cast(), backend.generator()]);
  const moves = cast.moves ? await backend.media(cast.moves) : undefined;
  const drafts = new Map(
    Object.entries(cast.characters).map(([id, character]) => [id, new Draft(character, true)]),
  );

  const studio = new Studio(canvas, moves, generator);
  new Screen(canvas).show(studio);
  let selected = '';
  /** What is on stage, or about to be. */
  let wantedTraits: Traits | undefined;
  let isFramed = false;

  const draw = latestOnly(async ({ id, traits }: { id: string; traits: Traits }) => {
    try {
      const draft = drafts.get(id);
      const isInGame = draft && !draft.isChanged && draft.now.traits === traits;
      if (!isInGame) say('Making…');
      const model = isInGame
        ? await backend.media(`${cast.folder}/${id}.glb`)
        : await backend.make(traits);
      studio.show(model);
      if (!isFramed) studio.frame('body');
      isFramed = true;
      if (wantedTraits && isSame(traits, wantedTraits)) say('');
    } catch (error) {
      complain(error);
    }
  });
  const preview = (traits: Traits) => {
    // The end of a drag asks for the same again.
    if (wantedTraits && isSame(traits, wantedTraits)) return;
    wantedTraits = traits;
    draw({ id: selected, traits });
  };

  /** Brings the page in line with the drafts. */
  const refresh = () => {
    const kinds = Map.groupBy(drafts.keys(), kindOf);
    people.replaceChildren(
      ...[...kinds].flatMap(([kind, ids]) => [
        element('h2', { textContent: labelOf(kind) }),
        ...ids.map((id) => {
          const draft = drafts.get(id);
          const entry = element('button', { type: 'button', className: 'entry', title: id });
          entry.textContent = draft?.now.name || id;
          entry.classList.toggle('changed', draft?.isChanged);
          entry.setAttribute('aria-current', String(id === selected));
          entry.addEventListener('click', () => select(id));
          return entry;
        }),
      ]),
    );
    const draft = drafts.get(selected);
    for (const id of ['copy', 'remove', 'roll']) button(id).disabled = !draft;
    button('save').disabled = !draft?.isChanged;
    button('undo').disabled = !draft?.canUndo;
    button('redo').disabled = !draft?.canRedo;
    if (!draft) return;
    if (nameInput.value !== draft.now.name) nameInput.value = draft.now.name;
    idInput.value = selected;
    // The game knows it by this name from the first time that it is saved.
    idInput.readOnly = !draft.isNew;
    sheet.show(draft.now.traits);
    preview(draft.now.traits);
  };
  const select = (id: string) => {
    selected = id;
    wantedTraits = undefined;
    refresh();
    people.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  const change = (part: Partial<Character>) => {
    const draft = drafts.get(selected);
    draft?.change({ ...draft.now, ...part });
    refresh();
  };

  const wishes = generator.leanings.map(({ name, no, yes }) => {
    const options = [`${no} or ${yes.toLowerCase()}`, no, yes].map((text, i) =>
      element('option', { value: String(i), textContent: text }),
    );
    const wish = element('select', { ariaLabel: `${no} or ${yes}` }, ...options);
    find('#leanings', HTMLElement).append(wish);
    return { name, wish };
  });
  const roll = () => {
    const leanings = wishes
      .filter(({ wish }) => wish.value !== '0')
      .map(({ name, wish }) => [name, wish.value === '2'] as const);
    return backend.random(Math.floor(Math.random() * 10_000), Object.fromEntries(leanings));
  };
  /** Rolls all traits of whoever is selected, or only those of one group. */
  const reroll = async (group?: string) => {
    const [id, draft] = [selected, drafts.get(selected)];
    const rolled = await roll();
    const taken = generator.traits.filter((trait) => !group || trait.group === group);
    const news = Object.fromEntries(taken.map(({ name }) => [name, rolled[name] ?? null]));
    // Somebody else may be selected by now.
    if (id === selected && draft) change({ traits: { ...draft.now.traits, ...news } });
  };

  const sheet = new Sheet(find('#traits', HTMLElement), generator.traits, {
    onChange(name, value, isFinal) {
      const now = drafts.get(selected)?.now;
      if (!now) return;
      const traits = { ...now.traits, [name]: value };
      if (isFinal) change({ traits });
      else preview(traits);
    },
    onRoll: (group) => void reroll(group).catch(complain),
  });

  const add = (character: Character) => {
    const id = freeId(selected || 'person_0', drafts.keys());
    drafts.set(id, new Draft(character, false));
    select(id);
  };
  const save = async () => {
    const [id, draft] = [selected, drafts.get(selected)];
    if (!draft?.isChanged) return;
    const character = draft.now;
    say('Saving…');
    await backend.save(id, character);
    draft.markSaved(character);
    refresh();
    say(`Saved ${character.name} as ${id}.`);
  };
  const remove = async () => {
    const [id, draft] = [selected, drafts.get(selected)];
    if (!draft) return;
    if (!draft.isNew) {
      const question = `Remove ${draft.now.name} (${id}) from ${game}? This deletes the model, too.`;
      if (!confirm(question)) return;
      await backend.remove(id);
    }
    const ids = [...drafts.keys()];
    const next = ids[ids.indexOf(id) + 1] ?? ids[ids.indexOf(id) - 1] ?? '';
    drafts.delete(id);
    select(next);
  };

  button('add').addEventListener('click', () => {
    roll()
      .then((traits) => add({ name: 'Somebody', traits }))
      .catch(complain);
  });
  button('copy').addEventListener('click', () => {
    const now = drafts.get(selected)?.now;
    if (now) add({ name: `${now.name} (copy)`, traits: now.traits });
  });
  button('remove').addEventListener('click', () => void remove().catch(complain));
  button('roll').addEventListener('click', () => void reroll().catch(complain));
  const undo = () => {
    drafts.get(selected)?.undo();
    refresh();
  };
  const redo = () => {
    drafts.get(selected)?.redo();
    refresh();
  };
  button('undo').addEventListener('click', undo);
  button('redo').addEventListener('click', redo);
  nameInput.addEventListener('change', () => {
    if (nameInput.value.trim()) change({ name: nameInput.value.trim() });
    else refresh();
  });
  idInput.addEventListener('change', () => {
    const draft = drafts.get(selected);
    const id = idInput.value;
    if (!draft?.isNew || id === selected) return;
    if (!ID.test(id) || drafts.has(id)) {
      say(drafts.has(id) ? 'Somebody has this id.' : 'Use small letters, digits and _.', true);
    } else {
      drafts.delete(selected);
      drafts.set(id, draft);
      selected = id;
    }
    refresh();
  });
  find('#sheet', HTMLFormElement).addEventListener('submit', (event) => {
    event.preventDefault();
    void save().catch(complain);
  });
  addEventListener('keydown', (event) => {
    if (!event.metaKey && !event.ctrlKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      void save().catch(complain);
    } else if (key === 'z' && document.activeElement !== nameInput) {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    }
  });
  addEventListener('beforeunload', (event) => {
    if ([...drafts.values()].some((draft) => draft.isChanged)) event.preventDefault();
  });

  for (const shot of ['body', 'face'] satisfies Shot[]) {
    const show = document.querySelector(`[data-shot="${shot}"]`);
    show?.addEventListener('click', () => studio.frame(shot));
  }
  clipSelect.append(
    ...studio.clips.map((value) => element('option', { value, textContent: labelOf(value) })),
  );
  clipSelect.disabled = studio.clips.length === 0;
  if (studio.clips.includes('idle')) clipSelect.value = 'idle';
  studio.play(clipSelect.value);
  clipSelect.addEventListener('change', () => studio.play(clipSelect.value));
  button('pause').addEventListener('click', () => {
    studio.paused = !studio.paused;
    button('pause').ariaPressed = String(studio.paused);
  });

  say('');
  select([...drafts.keys()][0] ?? '');
}

start().catch(complain);
