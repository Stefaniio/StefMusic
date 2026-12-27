fn main() {
    // 前端资源与图标都是编译期嵌入的，这里声明依赖，避免改了它们却打出旧资源
    println!("cargo:rerun-if-changed=../app");
    println!("cargo:rerun-if-changed=../app/index.html");
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build();
}
