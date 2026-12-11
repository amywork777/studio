import { describe, expect, it } from "vite-plus/test";

import { folderLabel, folderPlace, showInFolderInput } from "./folderLabel";

describe("folderLabel", () => {
  it("names the file manager of the computer the project is on", () => {
    expect(folderLabel("darwin")).toBe("Show in Finder");
    expect(folderLabel("windows")).toBe("Show in File Explorer");
    expect(folderLabel("linux")).toBe("Show in Files");
    expect(folderLabel("unknown")).toBe("Show in Files");
    expect(folderLabel(undefined)).toBe("Show in Files");
  });

  it("selects a file in its folder, never opening it, and opens a folder", () => {
    const file = "/Users/amy/Library/CloudStorage/GoogleDrive-amy/My Drive/bracket/notes.md";
    expect(showInFolderInput(file, "file")).toEqual({
      cwd: file,
      editor: "file-manager",
      reveal: true,
    });
    expect(showInFolderInput("C:\\Users\\amy\\bracket\\part.3mf", "file").reveal).toBe(true);
    expect(showInFolderInput("/Users/amy/Studio/bracket", "folder")).toEqual({
      cwd: "/Users/amy/Studio/bracket",
      editor: "file-manager",
    });
  });

  it("says where a project's folder is, its home folder written ~", () => {
    expect(folderPlace("/Users/amy/Studio/bracket")).toBe("~/Studio/bracket");
    expect(folderPlace("C:\\Users\\amy\\Studio\\bracket")).toBe("~\\Studio\\bracket");
    expect(folderPlace("/home/amy/parts")).toBe("~/parts");
    expect(folderPlace("/Volumes/Work/bracket")).toBe("/Volumes/Work/bracket");
    expect(folderPlace("/Users/amyx")).toBe("~");
  });
});
