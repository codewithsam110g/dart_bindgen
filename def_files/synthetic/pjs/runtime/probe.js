// JavaScript implementation of probe.d.ts for the dart2js runtime gate.
globalThis.self = globalThis;
class Texture {
  constructor() {
    this.dynamic = true;
    this.isTexture = true;
  }
}
class Accessibility {
  init(options) {
    return "init:" + options + ":" + (this instanceof Accessibility);
  }
}
class BaseLoader {
  getCacheAge() {
    return 12;
  }
}
class FetchLoader extends BaseLoader {
  getCacheAge() {
    return 34;
  }
}
class Observable {
  subscribe(...args) {
    return "subscribe:" + args.join("+");
  }
}
class Fragment {}
globalThis.makeTexture = () => new Texture();
globalThis.makeAccessibility = () => new Accessibility();
globalThis.makeFetchLoader = () => new FetchLoader();
globalThis.makeObservable = () => new Observable();
globalThis.makeFragment = () => new Fragment();
globalThis.bitrateOf = (fragment) => fragment.bitrate;
