fn main() {
    // Rebuild the embedded Windows icon when the ICO changes.
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
