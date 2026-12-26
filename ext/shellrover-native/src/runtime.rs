//! The Tokio runtime the SSH work runs on. TSX calls into this crate on
//! nsh's engine thread, which is not inside a Tokio runtime, and network
//! I/O (sockets, the agent's pipe, timers) needs one; so the crate keeps its
//! own and starts its tasks there, from whatever thread asks.

use std::future::Future;
use std::sync::OnceLock;

use tokio::runtime::{Builder, Runtime};
use tokio::task::JoinHandle;

/// Worker threads for the sessions' connections, SFTP and transfers.
const WORKER_THREADS: usize = 2;

fn runtime() -> &'static Runtime {
    static RUNTIME: OnceLock<Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| {
        Builder::new_multi_thread()
            .worker_threads(WORKER_THREADS)
            .thread_name("shellrover-ssh")
            .enable_all()
            .build()
            .expect("the SSH runtime could not start")
    })
}

/// Runs `future` on the SSH runtime; await the handle (from any executor) for its output.
pub fn spawn<F>(future: F) -> JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    runtime().spawn(future)
}

/// Runs `work` on the SSH runtime and waits for its result, a panic made an error.
pub async fn run<T: Send + 'static>(work: impl Future<Output = Result<T, String>> + Send + 'static) -> Result<T, String> {
    spawn(work).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    /// The engine thread is a plain thread: starting network work from one must work.
    #[test]
    fn starts_io_from_a_thread_without_a_runtime() {
        let (tx, rx) = std::sync::mpsc::channel();
        super::spawn(async move {
            tokio::time::sleep(Duration::from_millis(5)).await;
            let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            tx.send(listener.local_addr().unwrap().port()).unwrap();
        });
        let port = rx.recv_timeout(Duration::from_secs(5)).expect("the task did not run");
        assert!(port > 0);
    }
}
