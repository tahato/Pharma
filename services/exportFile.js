import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

// Saves the text as a file and opens the system share sheet (mail, drive, files...).
// The BOM lets spreadsheets read accents correctly.
export async function shareCsv(filename, text) {
  const uri = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(uri, `﻿${text}`, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  if (!(await Sharing.isAvailableAsync())) throw new Error("sharing unavailable");
  await Sharing.shareAsync(uri, {
    mimeType: "text/csv",
    dialogTitle: filename,
    UTI: "public.comma-separated-values-text",
  });
}
