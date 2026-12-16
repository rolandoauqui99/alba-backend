/** The folder a saved project is in; none for one never saved. */
export const projectFolder = (filePath: string | undefined): string | undefined => filePath?.replace(/[\\/][^\\/]*$/, '') || undefined;
