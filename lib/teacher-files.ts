/**
 * Every file one teacher has in the documents bucket, removed.
 *
 * The folder is the truth, not the upload rows. A row lookup stops at 1,000
 * rows (PostgREST's limit, and a teacher's purged rows are kept, so a busy
 * account passes it in a few months), and a file whose row was never written
 * -- the bytes stored, then the insert lost -- has no row to find. Either way
 * the rows then went and the photos stayed, with nothing left pointing at
 * them, after a deletion the published pages promise.
 *
 * Works with the service role or the teacher's own session: storage rules let
 * a teacher list and remove their own folder.
 */
export type FileBucket = {
  list(
    prefix: string,
    options: { limit: number; offset: number },
  ): PromiseLike<{ data: { name: string }[] | null; error: { message: string } | null }>;
  remove(
    paths: string[],
  ): PromiseLike<{ error: { message: string } | null }>;
};

const PAGE = 1000;
/** Files per remove call; well under the Storage API's per-call limit. */
const REMOVE_CHUNK = 500;

/** @param known paths the upload rows name, for anything outside the folder's top level. */
export async function removeTeacherFiles(
  bucket: FileBucket,
  teacherId: string,
  known: Iterable<string> = [],
): Promise<number> {
  // An empty id would list the whole bucket.
  if (!teacherId) throw new Error("removeTeacherFiles: no teacher id");
  const paths = new Set<string>();
  for (const path of known) if (path) paths.add(path);
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await bucket.list(teacherId, { limit: PAGE, offset });
    if (error) throw new Error(error.message);
    for (const item of data ?? [])
      if (item.name && item.name !== ".emptyFolderPlaceholder") paths.add(`${teacherId}/${item.name}`);
    if (!data || data.length < PAGE) break;
  }
  const all = [...paths];
  for (let i = 0; i < all.length; i += REMOVE_CHUNK) {
    const { error } = await bucket.remove(all.slice(i, i + REMOVE_CHUNK));
    // A file already gone is fine: a resumed deletion starts from a bucket the
    // first attempt may have half-emptied.
    if (error && !/not found/i.test(error.message)) throw new Error(error.message);
  }
  return all.length;
}
