use nsh_engine::{
    Bundle, EngineConfig,
    package::{HostProfile, RUNTIME_VERSION},
    updates,
};
use nsh_testing::Headless;
use std::{env, fs, path::Path, time::Duration};

const HOST: &str = "local.cordis.desktop.nsh";
const ID: &str = "local.cordis.desktop.nsh.lerobot";
fn main() {
    let root = env::args().nth(1).unwrap();
    let dir = Path::new(&root);
    let state = updates::updates_dir(dir, HOST)
        .join(updates::EXTENSIONS)
        .join(ID);
    fs::create_dir_all(&state).unwrap();
    let host = HostProfile::new(RUNTIME_VERSION);
    for (file, expected, trial) in [
        ("v1", 1, true),
        ("", 1, false),
        ("v2", 2, true),
        ("bad", 3, true),
        ("", 2, false),
        ("v1", 2, false),
        ("wrong", 2, false),
    ] {
        if !file.is_empty() {
            fs::copy(
                dir.join(format!("{file}.nshpkg")),
                state.join(updates::NEXT),
            )
            .unwrap();
        }
        let code = r#"import {Extensions} from 'nsh/extensions';
     import {mount,Text} from 'nsh';
     let count=0;
     Extensions.activate({ui:{},registerRenderer:r=>{if(r.id==='arm.spatial') count++}}).then(results=>{
       const result=results[0];
       mount(()=>Text({children:result?.ok && count===1?'registered':'failed'}))
     });"#;
        let mut bundle = Bundle::source(code.into()).with_app_id(Some(HOST));
        bundle.updater_config = Some(fs::read(dir.join("updater.json")).unwrap().into());
        updates::extensions_to_run(&mut bundle, None, Some(dir), &host);
        assert_eq!(bundle.extensions.len(), 1, "{file}");
        let ext = &bundle.extensions[0];
        assert_eq!(ext.build, expected, "{file}");
        assert_eq!(ext.trial.is_some(), trial, "{file}");
        let approval = ext.trial.clone();
        let mut app = Headless::start(EngineConfig::new(bundle)).unwrap();
        let result = app.wait_for_within(
            if file == "bad" {
                "failed"
            } else {
                "registered"
            },
            Duration::from_secs(3),
        );
        if file == "bad" {
            if let Err(message) = result {
                assert!(message.contains("intentional trial failure"), "{message}");
            }
        } else {
            result.unwrap();
        }
        if file != "bad" {
            if let Some(approval) = approval {
                approval.healthy();
            }
        }
        println!("OK {file} build={expected} trial={trial}");
        if file == "v2" {
            let mut disabled = Bundle::source(String::new()).with_app_id(Some(HOST));
            updates::extensions_to_run(&mut disabled, None, Some(dir), &host);
            assert!(disabled.extensions.is_empty());
            assert!(state.join(updates::CURRENT).exists());
            println!("OK host without extension grant does not load installed code");
        }
    }
}
