fn main() {
    let mut c_config = cc::Build::new();
    c_config
        .std("c11")
        .flag_if_supported("-Wno-unused-parameter");

    #[cfg(target_env = "msvc")]
    c_config.flag("-utf-8");

    if std::env::var("TARGET").unwrap() == "wasm32-unknown-unknown" {
        let Ok(wasm_headers) = std::env::var("DEP_TREE_SITTER_LANGUAGE_WASM_HEADERS") else {
            panic!(
                "Environment variable DEP_TREE_SITTER_LANGUAGE_WASM_HEADERS must be set by the language crate"
            );
        };

        c_config.include(&wasm_headers);
    }

    for directory in ["src", "inline/src"] {
        let src = std::path::Path::new(directory);
        c_config.include(src);
        for name in ["parser.c", "scanner.c"] {
            let path = src.join(name);
            println!("cargo:rerun-if-changed={}", path.display());
            c_config.file(path);
        }
    }
    println!("cargo:rerun-if-changed=src/lexer.h");

    c_config.compile("tree-sitter-css");
}
