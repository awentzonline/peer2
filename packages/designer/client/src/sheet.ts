import type { Trait, Traits, Value } from '../../protocol.ts';

export interface SheetEvents {
  /** `isFinal` is false while a slider or a colour is still being moved. */
  onChange(name: string, value: Value, isFinal: boolean): void;
  onRoll(group: string): void;
}

/** One control for every trait, in groups. */
export class Sheet {
  readonly #setters = new Map<string, (value: Value) => void>();
  readonly #traits: Trait[];

  constructor(place: HTMLElement, traits: Trait[], events: SheetEvents) {
    this.#traits = traits;
    const groups = Map.groupBy(traits, ({ group }) => group);
    const sections = [...groups].map(([group, members]) => {
      const roll = element('button', { type: 'button', textContent: 'Roll' });
      roll.setAttribute('aria-label', `Roll ${group.toLowerCase()}`);
      roll.addEventListener('click', () => events.onRoll(group));
      const header = element('header', {}, element('h2', { textContent: group }), roll);
      return element('section', {}, header, ...members.map((trait) => this.#row(trait, events)));
    });
    place.replaceChildren(...sections);
  }

  show(traits: Traits): void {
    for (const { name, default: usual } of this.#traits) {
      this.#setters.get(name)?.(traits[name] ?? usual);
    }
  }

  #row(trait: Trait, events: SheetEvents): HTMLElement {
    const change = (value: Value, isFinal = true) => events.onChange(trait.name, value, isFinal);
    const { control, set } = controlFor(trait, change);
    this.#setters.set(trait.name, set);
    const label = element('span', { textContent: labelOf(trait.name) });
    const row = element('div', { className: 'trait', title: trait.hint }, label, control);
    return row;
  }
}

interface Control {
  control: HTMLElement;
  set(value: Value): void;
}
type Change = (value: Value, isFinal?: boolean) => void;

function controlFor(trait: Trait, change: Change): Control {
  const label = labelOf(trait.name);
  switch (trait.kind) {
    case 'amount':
    case 'count': {
      const step = trait.kind === 'count' ? 1 : 0.01;
      const input = element('input', { type: 'range', ariaLabel: label });
      Object.assign(input, { min: `${trait.low}`, max: `${trait.high}`, step: `${step}` });
      const output = element('output', {});
      const show = (value: number) => {
        output.value = trait.kind === 'count' ? `${value}` : value.toFixed(2);
      };
      input.addEventListener('input', () => {
        show(input.valueAsNumber);
        change(input.valueAsNumber, false);
      });
      input.addEventListener('change', () => change(input.valueAsNumber));
      return {
        control: element('div', { className: 'slide' }, input, output),
        set(value) {
          input.value = String(value);
          show(Number(value));
        },
      };
    }
    case 'choice': {
      const options = trait.options.map((value) =>
        element('option', { value, textContent: labelOf(value) }),
      );
      const select = element('select', { ariaLabel: label }, ...options);
      select.addEventListener('change', () => change(select.value));
      return {
        control: select,
        set(value) {
          select.value = String(value);
        },
      };
    }
    case 'flag': {
      const box = element('input', { type: 'checkbox', ariaLabel: label });
      box.addEventListener('change', () => change(box.checked));
      return {
        control: box,
        set(value) {
          box.checked = value === true;
        },
      };
    }
    case 'color': {
      const swatches = trait.palette.map((color) => {
        const swatch = element('button', { type: 'button', className: 'swatch' });
        swatch.ariaLabel = `${label} ${color}`;
        swatch.style.background = color;
        return { value: color as string | null, swatch };
      });
      if (trait.optional) {
        const swatch = element('button', { type: 'button', className: 'swatch none' });
        swatch.textContent = 'None';
        swatches.unshift({ value: null, swatch });
      }
      for (const { value, swatch } of swatches) {
        swatch.addEventListener('click', () => change(value));
      }
      const picker = element('input', { type: 'color', ariaLabel: `${label}, any colour` });
      picker.addEventListener('input', () => change(picker.value, false));
      picker.addEventListener('change', () => change(picker.value));
      const buttons = swatches.map(({ swatch }) => swatch);
      return {
        control: element('div', { className: 'colors' }, ...buttons, picker),
        set(value) {
          for (const one of swatches) one.swatch.ariaPressed = String(one.value === value);
          if (typeof value === 'string') picker.value = value;
        },
      };
    }
  }
}

/** `nose_width` as "Nose width". */
export function labelOf(name: string): string {
  const words = name.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]>,
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const made = Object.assign(document.createElement(tag), properties);
  made.append(...children);
  return made;
}
