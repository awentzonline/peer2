import {
  AssetError,
  type Loaded,
  loadAssets,
  type Manifest,
  type Screen,
  type View,
} from '@peer/engine';
import { element } from './dom.ts';

/** A scene that shows how far loading is. It cannot use any assets itself. */
export interface ProgressView extends View {
  /** From 0 to 1. */
  progress: number;
  failed: boolean;
}

/** Shows `view` until all assets have arrived. If some do not, the player can try again. */
export async function loadWithProgress<M extends Manifest>(
  screen: Screen,
  manifest: M,
  view: ProgressView,
  text: string,
): Promise<Loaded<M>> {
  const panel = element<HTMLElement>('#loading');
  const bar = element<HTMLProgressElement>('#loading progress');
  const label = element<HTMLElement>('#loading p');
  const retry = element<HTMLButtonElement>('#loading button');
  screen.show(view);

  for (;;) {
    panel.hidden = false;
    retry.hidden = true;
    view.failed = false;
    try {
      const assets = await loadAssets(manifest, {
        onProgress({ fraction, loaded, total }) {
          view.progress = bar.value = fraction;
          label.textContent = `${text} ${loaded} of ${total}`;
        },
      });
      panel.hidden = true;
      return assets;
    } catch (error) {
      if (!(error instanceof AssetError)) throw error;
      console.error(error.message, error.failures);
      view.failed = true;
      label.textContent = `${error.message}. Check your connection.`;
      retry.hidden = false;
      await new Promise((resolve) => retry.addEventListener('click', resolve, { once: true }));
    }
  }
}
