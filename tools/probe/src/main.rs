//! Uses the standard library features that the port relies on. The output must be the same under rustc and Rattle.
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fmt;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
enum Kind { Time, Space }

#[derive(Clone, Debug)]
enum Value { Int(i64), Text(String), List(Vec<Value>) }

#[derive(Debug)]
enum Error { Io(std::io::Error), Bad { line: usize, what: String } }
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Io(e) => write!(f, "io: {e}"),
            Error::Bad { line, what } => write!(f, "line {line}: {what}"),
        }
    }
}
impl std::error::Error for Error {}
impl From<std::io::Error> for Error { fn from(e: std::io::Error) -> Self { Error::Io(e) } }

struct Schema { name: &'static str, kind: Kind, fields: &'static [(&'static str, u32)] }
static TABLE: &[Schema] = &[
    Schema { name: "ConstraintBasicCompulsoryTime", kind: Kind::Time, fields: &[("Weight_Percentage", 1)] },
    Schema { name: "ConstraintTeacherHomeRoom", kind: Kind::Space, fields: &[("Teacher", 1), ("Room", 2)] },
];

fn parse(text: &str) -> Result<Vec<i32>, Error> {
    text.lines().enumerate().map(|(i, l)| {
        l.trim().parse::<i32>().map_err(|e| Error::Bad { line: i + 1, what: format!("{l:?}: {e}") })
    }).collect()
}

/// Depth-first recursion with a matrix, like the generator.
fn search(level: usize, m: &mut Vec<Vec<i32>>, used: &mut [bool], calls: &mut u64) -> bool {
    *calls += 1;
    if level == m.len() { return true; }
    for c in 0..used.len() {
        if !used[c] && (level == 0 || m[level - 1].iter().position(|&x| x == 1).is_none_or(|p| p.abs_diff(c) > 1)) {
            used[c] = true;
            m[level][c] = 1;
            if search(level + 1, m, used, calls) { return true; }
            m[level][c] = 0;
            used[c] = false;
        }
    }
    false
}

fn serve(listener: TcpListener, hits: Arc<Mutex<u32>>) -> Result<(), Error> {
    for _ in 0..2 {
        let (stream, _) = listener.accept()?;
        let mut reader = BufReader::new(stream);
        let mut line = String::new();
        reader.read_line(&mut line)?;
        *hits.lock().unwrap() += 1;
        let body = format!("you sent {}", line.trim_end());
        write!(reader.get_mut(), "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{}", body.len(), body)?;
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut map: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, w) in "maths art maths pe art maths".split_whitespace().enumerate() { map.entry(w.to_string()).or_default().push(i); }
    let sorted: BTreeMap<_, _> = map.iter().collect();
    println!("{sorted:?}");
    let set: HashSet<i32> = [3, 1, 2, 3].into_iter().collect();
    let mut v: Vec<i32> = set.into_iter().collect();
    v.sort_by(|a, b| b.cmp(a));
    println!("{v:?}");
    let mut pairs = vec![(2, 'b'), (1, 'z'), (2, 'a'), (1, 'y')];
    pairs.sort_by_key(|p| p.0); // has to be stable
    println!("{pairs:?}");
    let mut queue: VecDeque<_> = (0..5).collect();
    queue.rotate_left(2);
    println!("{queue:?}");
    println!("{:.3} {} {} {:>8.2}| {:e} {}", 95.0f64, 99.75f64, 0.1f64 + 0.2, 2.0f64 / 3.0, 1234.5f64, 1e21f64);
    println!("{:?} {:?}", "99.5".parse::<f64>(), "x".parse::<f64>().is_err());
    println!("{}", TABLE.iter().map(|s| format!("{}:{:?}:{}", s.name, s.kind, s.fields.len())).collect::<Vec<_>>().join(";"));
    println!("{:?}", Value::List(vec![Value::Int(-4), Value::Text("Café ✗ 时间".into())]));
    println!("{:?}", "Café ✗".char_indices().map(|(i, c)| (i, c.len_utf8())).collect::<Vec<_>>());
    println!("{:?} / {}", parse("1\n 2 \n3"), parse("1\nq").unwrap_err());

    let n = 9;
    let (mut m, mut used, mut calls) = (vec![vec![0; n]; n], vec![false; n], 0);
    let found = search(0, &mut m, &mut used, &mut calls);
    println!("{found} {calls}");

    let dir = std::env::temp_dir().join(format!("probe-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    let file = dir.join("a.txt");
    std::fs::write(&file, "héllo\n")?;
    std::fs::rename(&file, dir.join("b.txt"))?;
    println!("{:?}", std::fs::read_to_string(dir.join("b.txt"))?);
    println!("{:?}", std::fs::read_dir(&dir)?.map(|e| e.map(|e| e.file_name())).collect::<Result<Vec<_>, _>>()?);
    println!("{:?}", std::fs::read("/no/such/file").map_err(|e| e.kind()));
    std::fs::remove_dir_all(&dir)?;

    let hits = Arc::new(Mutex::new(0));
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let address = listener.local_addr()?;
    let server = { let hits = Arc::clone(&hits); std::thread::spawn(move || serve(listener, hits).map_err(|e| e.to_string())) };
    for word in ["one", "two"] {
        let mut s = TcpStream::connect(address)?;
        writeln!(s, "{word}")?;
        let mut answer = String::new();
        s.read_to_string(&mut answer)?;
        println!("{answer:?}");
    }
    server.join().unwrap()?;
    println!("hits {}", *hits.lock().unwrap());

    let stop = Arc::new(AtomicBool::new(false));
    let worker = { let stop = Arc::clone(&stop); std::thread::spawn(move || { while !stop.load(Ordering::Relaxed) { std::thread::yield_now(); } 7 }) };
    stop.store(true, Ordering::Relaxed);
    println!("worker {}", worker.join().unwrap());
    Ok(())
}
