mod native_pgo;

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
        c_config.include(directory);
        println!("cargo:rerun-if-changed={directory}");
    }
    for (directory, language) in [("src", "css"), ("inline/src", "css_inline")] {
        let src = std::path::Path::new(directory);
        let sources = [src.join("parser.c"), src.join("scanner.c")];
        let profile =
            std::path::PathBuf::from(format!("bindings/rust/native-pgo-{language}.proftext"));
        if !native_pgo::add_objects(&mut c_config, &sources, "s", &profile) {
            c_config.files(&sources);
        }
    }

    c_config.compile("tree-sitter-css");
}
