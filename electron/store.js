'use strict';
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

/** Простое JSON-хранилище в папке userData (переживает перезапуск). */
class Store {
  constructor(name, fallback) {
    this.file = path.join(app.getPath('userData'), `${name}.json`);
    this.fallback = fallback;
    this.timer = null;
    this.data = this.load();
  }
  load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return structuredClone(this.fallback);
    }
  }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('Не удалось сохранить', this.file, err);
    }
  }
}

module.exports = { Store };
