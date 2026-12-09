// One wardrobe item as a PNG with its details inside: saving such a file, and reading a picked one.
// The bytes are handled in ../core/outfit-card.js.

import { toast } from '../st/host.js';
import { refBase64, resizeToBase64, base64ToBlob } from '../st/files.js';
import { pictureMimeOf } from '../core/wardrobe.js';
import { writeOutfitCard, readOutfitCard, cardFileName, isPng } from '../core/outfit-card.js';
import { tr } from '../core/i18n.js';

/** Save an item as a PNG file: its picture with the name, description, section and tags inside. */
export async function shareItemPng(item) {
    try {
        let b64 = await refBase64(item);
        if (!b64) { toast('warning', tr('Картинка этой вещи не открылась')); return false; }
        const mime = pictureMimeOf(b64);
        // The text chunk exists only in PNG: any other kind of picture is drawn again as one.
        if (mime !== 'image/png') b64 = await resizeToBase64(`data:${mime};base64,${b64}`, 4096, 'image/png');
        const bytes = writeOutfitCard(new Uint8Array(await base64ToBlob(b64, 'image/png').arrayBuffer()), item);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
        a.download = cardFileName(item.name);
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
        toast('success', tr('Файл сохранён. Пересылайте его как файл: мессенджер, отправляя «как фото», вырежет описание.'), 7000);
        return true;
    } catch (e) { toast('error', tr(`Не получилось сохранить файл: {0}`, e?.message || e), 6000); return false; }
}

/** What a picked file is: { card } when it carries an item's details, { picture: true } for a picture without them, else { text }. */
export async function readOutfitFile(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const card = readOutfitCard(bytes);
    if (card) return { card };
    if (isPng(bytes) || String(file.type || '').startsWith('image/')) return { picture: true };
    return { text: new TextDecoder().decode(bytes) };
}

/** The details inside a picked picture, or null: for the ordinary «add a picture» path, which must never fail on this. */
export async function cardInFile(file) {
    try { return readOutfitCard(new Uint8Array(await file.arrayBuffer())); } catch { return null; }
}
