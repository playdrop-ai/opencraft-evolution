/** Local mock for the packaged-game profile rehearsal. No account or network. */
const mock = parent.mockPlaydrop;
window.playdrop = {
  async init() {
    const sdk = await mock.init();
    let selected = "asset:playdrop/nat@r1";
    const callbacks = new Set(), subscribe = sdk.me.onAuthChange.bind(sdk.me);
    Object.defineProperty(sdk.me, "selectedProfileAssetRef", { get: () => selected });
    sdk.me.onAuthChange = (callback) => {
      const off = subscribe(callback);
      callbacks.add(callback);
      return () => { callbacks.delete(callback); off?.(); };
    };
    window.pickMockSkin = (skin) => {
      selected = "asset:playdrop/" + skin + "@r1";
      const { isLoggedIn, userId, username } = sdk.me;
      for (const callback of callbacks) callback({ isLoggedIn, userId, username, selectedProfileAssetRef: selected });
    };
    const assets = location.origin + "/film-avatars/assets/";
    sdk.libs = {
      avatarKit: {
        async load() {
          const kit = await import("/film-avatars/kit.mjs");
          return { createAvatarKit: (options) => kit.createAvatarKit({ ...options, assetBaseUrl: assets, packagedAssetBaseUrl: assets }) };
        },
      },
    };
    return sdk;
  },
};
