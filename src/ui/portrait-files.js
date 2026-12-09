// Portrait pictures as files: shared by the portraits window and the saved looks.

import { resizeToBase64, uploadImage, refBase64 } from '../st/files.js';
import { pictureMimeOf } from '../core/wardrobe.js';

/** What to show for a row or a look: its file, or the inline copy older data may carry. */
export function refSrc(ref) {
    if (ref?.imagePath) return ref.imagePath;
    const b = ref?.imageBase64 || ref?.imageData;
    return b ? `data:image/jpeg;base64,${b}` : '';
}

/** Shrink a picture (or the piece of it inside `box`) to portrait size and save it as a new file. Returns its path. */
export async function savePortrait(dataUrl, label, box = null) {
    const base64 = await resizeToBase64(dataUrl, 768, 'image/jpeg', 0.85, box);
    const safe = String(label || 'ref').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40) || 'ref';
    return await uploadImage({ base64, format: 'jpeg', folder: 'iig_refs', filename: `iig_ref_${safe}_${Date.now()}` });
}

/** A row's or a look's picture as a data URL, '' when it does not open. */
export async function portraitDataUrl(ref) {
    const b64 = await refBase64(ref);
    return b64 ? `data:${pictureMimeOf(b64) || 'image/jpeg'};base64,${b64}` : '';
}
