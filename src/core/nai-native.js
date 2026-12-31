// NovelAI's own request format sent through a proxy that passes it on (POST {address}/ai/generate-image).
// Unlike the OpenAI-style address it keeps the character parts apart and carries Precise Reference pictures.
import { buildGenerateRequest, normalizePreciseRefs } from '../../server-plugin/nai-vibe/request.mjs';

/** Path of the native address under the proxy's root. */
export const NAI_NATIVE_PATH = '/ai/generate-image';

/** From this many people on, the text address would mix them: one prompt holds everybody. */
export const NAI_NATIVE_MIN_PEOPLE = 2;

/**
 * `body` = what buildNaiPluginBody gives (prompt, characters, negative, knobs); `refs` = [{ image, type, strength, name }]
 * with PNG pictures. Returns the NovelAI request when it carries something the text address cannot: a reference that
 * goes, or two and more people in parts of their own. Otherwise null: the caller then keeps to the text address.
 */
export function naiNativeRequest(body, refs = []) {
    const director = normalizePreciseRefs(refs).filter(r => r.image).map(r => ({ image: r.image, description: r.description, strength: r.strength }));
    // The proxy counts its own quota: nothing here is clamped to NovelAI's free tier.
    const request = buildGenerateRequest({ ...body, allow_anlas: true }, [], director);
    const p = request.parameters;
    return p.director_reference_images || p.v4_prompt.caption.char_captions.length >= NAI_NATIVE_MIN_PEOPLE ? request : null;
}

/** The picture of a JSON answer ({ images: [{ image: base64 PNG }] }) as a data URL, '' when there is none. */
export function naiNativeImage(answer) {
    const b64 = answer?.images?.[0]?.image;
    return typeof b64 === 'string' && b64.length > 100 ? `data:image/png;base64,${b64.replace(/^data:image\/png;base64,/, '')}` : '';
}
