// In-game credits (required by the CC BY licences of the 3D models). Source: assets/manifest.json.
import manifest from '../../assets/manifest.json';

export class Credits {
  readonly el: HTMLDivElement;
  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'credits hidden';
    const rows = manifest.models.map((m) => `<li><b>${m.title}</b> — ${m.author} · <a href="${m.source}" target="_blank" rel="noopener">source</a> · ${m.licence}</li>`).join('');
    const tex = manifest.textures.map((t) => `<li><b>Textures</b>: ${t.title} — ${t.author} · ${t.licence}</li>`).join('');
    this.el.innerHTML = `<div class="credits-card"><h2>Credits</h2>
      <p>Terrain: Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA. Map data © OpenStreetMap contributors (ODbL).</p>
      <ul>${rows}${tex}</ul>
      <p>Architecture, roads, stairs, sky and sound are made in code for this game. Positions of uncertain details are marked TODO-VERIFY in the game data.</p>
      <button type="button" class="tbtn">Close</button></div>`;
    this.el.querySelector('button')!.addEventListener('click', () => this.toggle(false));
    root.appendChild(this.el);
  }
  toggle(on = this.el.classList.contains('hidden')) { this.el.classList.toggle('hidden', !on); }
}
