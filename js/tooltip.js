export class Tooltip {
  constructor() {
    this.el = document.getElementById('tooltip');
  }

  show(x, y, html) {
    if (!this.el) return;
    this.el.innerHTML = html;
    this.el.style.display = 'block';
    this._position(x, y);
  }

  hide() {
    if (!this.el) return;
    this.el.style.display = 'none';
  }

  _position(x, y) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const tw = this.el.offsetWidth + 16;
    const th = this.el.offsetHeight + 16;
    const left = x + tw > W ? x - tw : x + 16;
    const top  = y + th > H ? y - th : y + 16;
    this.el.style.left = left + 'px';
    this.el.style.top  = top  + 'px';
  }
}
