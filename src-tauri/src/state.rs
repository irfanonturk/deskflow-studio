use std::net::Ipv4Addr;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, RwLock,
    },
};

use anyhow::Context;
use rand::{distributions::Alphanumeric, Rng};
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager};
use tokio::sync::{broadcast, oneshot, watch, Mutex, RwLock as AsyncRwLock, Semaphore};

use crate::{db, models::MobileEvent, security::RateLimiter};

pub struct PhoneListener {
    pub shutdown: oneshot::Sender<()>,
    pub task: tokio::task::JoinHandle<()>,
}

#[derive(Clone)]
pub struct AppState {
    pub inner: Arc<AppStateInner>,
}

pub struct AppStateInner {
    pub data_dir: PathBuf,
    pub db: SqlitePool,
    pub host: String,
    pub port: u16,
    pairing_token: RwLock<String>,
    pub events: broadcast::Sender<MobileEvent>,
    pub revocations: watch::Sender<u64>,
    pub phone_enabled: AtomicBool,
    pub phone_listener: Mutex<Option<PhoneListener>>,
    pub requests: RateLimiter,
    pub image_jobs: Arc<Semaphore>,
    pub sockets: Arc<Semaphore>,
    pub storage_lock: AsyncRwLock<()>,
}

impl AppState {
    pub async fn new(app: AppHandle) -> anyhow::Result<Self> {
        #[cfg(debug_assertions)]
        if std::env::var_os("DESKFLOW_REVIEW_ONLY").is_some() {
            anyhow::ensure!(app.config().identifier == "com.deskflow.security-review", "Review mode refuses to open the personal application data directory");
        }
        let data_dir = app
            .path()
            .app_data_dir()
            .context("missing app data directory")?;
        let host = local_ip_address::local_ip()
            .ok()
            .and_then(|ip| match ip {
                std::net::IpAddr::V4(addr) => Some(addr),
                std::net::IpAddr::V6(_) => None,
            })
            .unwrap_or(Ipv4Addr::LOCALHOST)
            .to_string();
        // Review builds with a different identifier must not copy personal legacy data.
        if app.config().identifier == "com.deskflow.studio" {
            db::migrate_legacy_data(&data_dir)?;
        }
        Self::in_directory(data_dir, host, 8080).await
    }

    pub async fn in_directory(data_dir: PathBuf, host: String, port: u16) -> anyhow::Result<Self> {
        let db = db::connect_in_directory(&data_dir).await?;
        let (events, _) = broadcast::channel(128);
        let (revocations, _) = watch::channel(0);
        std::fs::create_dir_all(data_dir.join("snapshots"))?;

        Ok(Self {
            inner: Arc::new(AppStateInner {
                data_dir,
                db,
                host,
                port,
                pairing_token: RwLock::new(Self::new_token()),
                events,
                revocations,
                phone_enabled: AtomicBool::new(false),
                phone_listener: Mutex::new(None),
                requests: RateLimiter::default(),
                image_jobs: Arc::new(Semaphore::new(2)),
                sockets: Arc::new(Semaphore::new(8)),
                storage_lock: AsyncRwLock::new(()),
            }),
        })
    }

    pub fn dashboard_url(&self) -> String {
        format!(
            "http://{}:{}/pair/{}",
            self.inner.host,
            self.inner.port,
            self.token()
        )
    }

    pub fn verify_token(&self, token: &str) -> bool {
        token == self.token()
    }

    pub fn token(&self) -> String {
        self.inner
            .pairing_token
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }

    pub fn rotate_token(&self) {
        *self
            .inner
            .pairing_token
            .write()
            .unwrap_or_else(|p| p.into_inner()) = Self::new_token();
        self.inner
            .revocations
            .send_modify(|revision| *revision = revision.wrapping_add(1));
    }

    pub fn phone_enabled(&self) -> bool {
        self.inner.phone_enabled.load(Ordering::Acquire)
    }

    fn new_token() -> String {
        rand::thread_rng()
            .sample_iter(&Alphanumeric)
            .take(32)
            .map(char::from)
            .collect()
    }
}
