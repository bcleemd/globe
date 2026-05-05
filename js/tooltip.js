export class Tooltip {
  constructor() {
    this.el = document.getElementById('tooltip');
    this.lastHtml = '';
    this.lastMode = '';
  }

  show(x, y, html) {
    if (!this.el) return;
    if (this.lastMode !== 'floating') {
      this.el.classList.remove('mobile-panel');
      this.lastMode = 'floating';
    }
    if (html !== this.lastHtml) {
      this.el.innerHTML = html;
      this.lastHtml = html;
    }
    this.el.style.display = 'block';
    this._position(x, y);
  }

  showPanel(html) {
    if (!this.el) return;
    if (this.lastMode !== 'panel') {
      this.el.classList.add('mobile-panel');
      this.lastMode = 'panel';
    }
    if (html !== this.lastHtml) {
      this.el.innerHTML = html;
      this.lastHtml = html;
    }
    this.el.style.display = 'block';
    this.el.style.left = '';
    this.el.style.top = '';
  }

  hide() {
    if (!this.el) return;
    this.el.style.display = 'none';
    this.el.classList.remove('mobile-panel');
    this.lastHtml = '';
    this.lastMode = '';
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
