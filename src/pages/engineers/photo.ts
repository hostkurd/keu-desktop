import { api } from '../../lib/api';
import { uploadOne } from '../documents/docs';

/**
 * An engineer's photo is a document of type "Personal photo" in their
 * documents (with a small copy for lists); the engineer points to it.
 */
export async function savePhoto(engineerId: number, picture: Blob): Promise<number> {
  const doc = await uploadOne({ owner: 'engineer', id: engineerId }, { name: 'photo.jpg', type: 'image/jpeg', data: picture }, { title: 'Personal photo', category_id: null, note: null, guess_type: true });
  await api.put(`/engineers/${engineerId}/photo`, { document_id: doc.id });
  return doc.id;
}

/** The engineer no longer shows a photo; the picture stays in their documents. */
export async function removePhoto(engineerId: number): Promise<void> {
  await api.put(`/engineers/${engineerId}/photo`, { document_id: null });
}
