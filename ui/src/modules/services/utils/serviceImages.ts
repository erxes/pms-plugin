/** Products keep core file ids; uploads and `<img>` use the file's address. */
const FILE_ADDRESS = /^\/core\/v1\/files\/([^/?#]+)\/download/u;

export const imageUrl = (id: string) => `/core/v1/files/${encodeURIComponent(id)}/download`;

/** The file id in an address an upload returned, or null for anything else. */
export const fileIdOf = (address: string) => {
  const id = FILE_ADDRESS.exec(address)?.[1];

  return id ? decodeURIComponent(id) : null;
};
