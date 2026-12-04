// Web has no keychain. sessionStorage is cleared when the tab closes. Web is not a shipped target.
export async function setItemAsync(key: string, value: string): Promise<void> {
  sessionStorage.setItem(key, value);
}
export async function getItemAsync(key: string): Promise<string | null> {
  return sessionStorage.getItem(key);
}
export async function deleteItemAsync(key: string): Promise<void> {
  sessionStorage.removeItem(key);
}
