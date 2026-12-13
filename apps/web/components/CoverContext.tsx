"use client";
import {
  useState,
  useRef,
  useContext,
  createContext,
  useEffect,
  type ReactNode,
} from "react";
type Choice = {
  preview?: string;
  file?: File;
  problem?: string;
  pending: boolean;
  selectFile: (f?: File, onChosen?: (preview: string) => void) => Promise<void>;
};
const Cover = createContext<Choice | null>(null);
export function useCover() {
  const ctx = useContext(Cover);
  if (!ctx) throw Error("CoverProvider missing");
  return ctx;
}
// Keeping the file in the page tree lets it travel to the editor without storage or a URL parameter.
export function CoverProvider({ children }: { children: ReactNode }) {
  const [chosen, set] = useState<{ file: File; preview: string }>(),
    [pending, setPending] = useState(false),
    [problem, warn] = useState("");
  const version = useRef(0);
  useEffect(
    () => () => {
      if (chosen) URL.revokeObjectURL(chosen.preview);
    },
    [chosen],
  );
  async function selectFile(file?: File, onChosen?: (preview: string) => void) {
    const turn = ++version.current;
    warn("");
    if (!file) {
      setPending(false);
      set(undefined);
      return;
    }
    setPending(true);
    try {
      if (
        file.size > 5_000_000 ||
        !["image/jpeg", "image/png", "image/webp"].includes(file.type)
      )
        throw Error();
      const image = await createImageBitmap(file);
      image.close();
      if (turn !== version.current) return;
      const preview = URL.createObjectURL(file);
      set({ file, preview });
      onChosen?.(preview);
    } catch {
      if (turn === version.current) warn("Выберите JPG, PNG или WebP до 5 МБ.");
    } finally {
      if (turn === version.current) setPending(false);
    }
  }
  return (
    <Cover.Provider value={{ ...chosen, selectFile, problem, pending }}>
      {children}
    </Cover.Provider>
  );
}
