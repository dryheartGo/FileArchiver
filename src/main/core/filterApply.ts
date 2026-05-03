import * as path from "path";
import { FileItem, FilterCondition, FilterConfig } from "../../shared/types";

export function matchCondition(
  file: FileItem,
  condition: FilterCondition,
): boolean {
  switch (condition.type) {
    case "name-contains":
      return file.name.toLowerCase().includes(condition.value.toLowerCase());
    case "name-regex": {
      try {
        const regex = new RegExp(condition.value, "i");
        return regex.test(file.name);
      } catch {
        return false;
      }
    }
    case "ext": {
      const exts = condition.value
        .split(",")
        .map((e) => e.trim().toLowerCase());
      const ext = path.extname(file.name).toLowerCase();
      return (
        exts.includes(ext) ||
        exts.some((e) => (e.startsWith(".") ? e === ext : `.${e}` === ext))
      );
    }
    case "size-lt":
      return file.size < parseInt(condition.value, 10);
    case "size-gt":
      return file.size > parseInt(condition.value, 10);
    case "modified-before":
      return file.modifiedAt < new Date(condition.value).getTime();
    case "modified-after":
      return file.modifiedAt > new Date(condition.value).getTime();
    default:
      return true;
  }
}

export function applyFilterConfig(
  files: FileItem[],
  config: FilterConfig,
): FileItem[] {
  return files.filter((file) => {
    if (config.operator === "and") {
      return config.conditions.every((c) => matchCondition(file, c));
    }
    return config.conditions.some((c) => matchCondition(file, c));
  });
}
