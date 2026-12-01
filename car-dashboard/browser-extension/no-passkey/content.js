// The cloud browser can't show Chrome's passkey sheet (it isn't part of the
// live view), and while that sheet waits the tab takes no clicks, forever.
// A passkey request is declined at once instead, exactly as Chrome does when
// the user closes the sheet (NotAllowedError), so the site offers another way.
// Linux Chrome has no built-in authenticator, so "not available" is what a
// real Linux machine reports too. Autofill (conditional) requests are left
// alone: they don't block the page.
(() => {
    const creds = navigator.credentials;
    if (!creds) return;
    const declined = () => Promise.reject(new DOMException("The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.", "NotAllowedError"));
    // Proxies keep the functions looking native (toString, name, length).
    const wrap = (fn, isModalPasskey) =>
        new Proxy(fn, {
            apply(target, thisArg, args) {
                return isModalPasskey(args[0]) ? declined() : Reflect.apply(target, thisArg, args);
            },
        });
    const CredentialsContainerProto = Object.getPrototypeOf(creds);
    const getDesc = Object.getOwnPropertyDescriptor(CredentialsContainerProto, "get");
    const createDesc = Object.getOwnPropertyDescriptor(CredentialsContainerProto, "create");
    if (getDesc) Object.defineProperty(CredentialsContainerProto, "get", { ...getDesc, value: wrap(getDesc.value, (o) => !!(o && o.publicKey && o.mediation !== "conditional")) });
    if (createDesc) Object.defineProperty(CredentialsContainerProto, "create", { ...createDesc, value: wrap(createDesc.value, (o) => !!(o && o.publicKey)) });
    const PKC = window.PublicKeyCredential;
    if (PKC && typeof PKC.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
        const d = Object.getOwnPropertyDescriptor(PKC, "isUserVerifyingPlatformAuthenticatorAvailable");
        Object.defineProperty(PKC, "isUserVerifyingPlatformAuthenticatorAvailable", { ...d, value: new Proxy(d.value, { apply: () => Promise.resolve(false) }) });
    }
})();
