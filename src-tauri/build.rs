fn main() {
    // 前端资源是编译期嵌入的，这里显式声明依赖，避免改了 app/ 却打出旧资源
    println!("cargo:rerun-if-changed=../app");
    println!("cargo:rerun-if-changed=../app/index.html");
    tauri_build::build();
}
