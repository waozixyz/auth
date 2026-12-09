import { isObject as checkObject } from "ziran/json/json";

export function isObject(value: unknown): value is Record<string, unknown> {
  return checkObject(value);
}
