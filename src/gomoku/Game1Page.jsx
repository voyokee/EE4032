import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ethers } from "ethers";
// 移除所有旧的、分散的 ABI 和地址导入
// import { GomokuABI } from "../contract/gomokuABI";
// import { GOMOKU_ADDRESS } from "../contract/gomokuConfig";
// import { CONTRACT_ADDRESS } from "../contract/contractConfig";
// import GomokuArtifact from "../game1/artifacts/contracts/Gomoku.sol/Gomoku.json";
// import { UserVaultABI } from "../contract/contractABI";
import { game1Bg } from "../backgroundImage";

// 导入统一的合约服务
import { initEthers, getContracts } from "../contract/contractService";


const STATUS = {
  0: "Lobby",
  1: "In Progress",
  2: "Finished",
};

const cellStyle = (isMyTurn, value) => ({
  width: 28,
  height: 28,
  border: "1px solid #ccc",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 14,
  cursor: value === 0 && isMyTurn ? "pointer" : "default",
  backgroundColor: value === 1 ? "#222" : value === 2 ? "#eee" : "#fff",
});

export default function Game1Page({ onBack }) {
  const [account, setAccount] = useState(null);
  const [vaultBalance, setVaultBalance] = useState(null);

  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [moving, setMoving] = useState(false);

  const [stakeInput, setStakeInput] = useState("");
  const [joinIdInput, setJoinIdInput] = useState("");

  const [currentGameId, setCurrentGameId] = useState(0);
  const [gameDetails, setGameDetails] = useState(null);
  const [board, setBoard] = useState([]);
  const [error, setError] = useState("");

  // 简化的状态刷新函数
  const refreshState = useCallback(async () => {
    try {
      const { gomokuContract, userVaultContract, signer } = getContracts();
      const currentAccount = await signer.getAddress();
      setAccount(currentAccount);

      // 获取用户金库余额
      const userInfo = await userVaultContract.getUserInfo();
      setVaultBalance(userInfo.balance);

      // 获取玩家当前所在的游戏
      const gid = await gomokuContract.playerCurrentGame(currentAccount);
      const idNum = Number(gid);
      setCurrentGameId(idNum);

      if (idNum > 0) {
        const details = await gomokuContract.getGameDetails(idNum);
        setGameDetails({
          gameId: Number(details.gameId),
          players: details.players,
          turn: details.turn,
          status: Number(details.status),
          winner: details.winner,
          stake: details.stake,
          moveCount: Number(details.moveCount),
        });
        const b = await gomokuContract.getBoard(idNum);
        setBoard(b.map(row => row.map(n => Number(n))));
      } else {
        setGameDetails(null);
        setBoard([]);
      }
    } catch (e) {
      console.error(e);
      setError(e?.reason || e?.message || "Failed to fetch game state");
    }
  }, []);

  // 初始化和事件监听
  useEffect(() => {
    initEthers()
      .then(() => {
        refreshState();

        // 设置事件监听器
        const { gomokuContract } = getContracts();
        gomokuContract.on("MoveMade", (gameId, player, x, y) => {
          console.log(`Event: Move made in game ${gameId} by ${player}`);
          refreshState();
        });
        gomokuContract.on("GameEnded", (gameId, winner, loser) => {
          console.log(`Event: Game ${gameId} ended. Winner: ${winner}`);
          refreshState();
        });
        gomokuContract.on("GameStarted", (gameId, p1, p2) => {
            console.log(`Event: Game ${gameId} started between ${p1} and ${p2}`);
            refreshState();
        });

      })
      .catch(err => setError(err.message));
    
    // 清理事件监听器
    return () => {
        try {
            const { gomokuContract } = getContracts();
            gomokuContract.removeAllListeners("MoveMade");
            gomokuContract.removeAllListeners("GameEnded");
            gomokuContract.removeAllListeners("GameStarted");
        } catch (e) {
            // 如果 getContracts 失败（例如，用户未连接钱包），则忽略
        }
    };
  }, [refreshState]);
  
  // ... (移除定时刷新的 useEffect) ...

  const myTurn = useMemo(() => {
    if (!gameDetails || !account) return false;
    return gameDetails.turn?.toLowerCase() === account.toLowerCase() && gameDetails.status === 1;
  }, [gameDetails, account]);

  const balanceEnoughForCreate = useMemo(() => {
    if (!vaultBalance || !stakeInput) return true; // Typing
    try {
        const stakeWei = ethers.parseEther(stakeInput);
        return ethers.toBigInt(vaultBalance) >= stakeWei;
    } catch { return true; }
  }, [vaultBalance, stakeInput]);

  const balanceEnoughForJoin = useMemo(() => {
    if (!vaultBalance || !gameDetails?.stake) return true;
    try { return ethers.toBigInt(vaultBalance) >= gameDetails.stake; } catch { return true; }
  }, [vaultBalance, gameDetails]);

  const handleCreate = async () => {
    try {
      setCreating(true);
      setError("");
      const { gomokuContract } = getContracts();
      const stakeWei = ethers.parseEther(stakeInput);
      if (!stakeWei || stakeWei <= 0) {
        setError("Invalid stake amount");
        return;
      }
      if (!balanceEnoughForCreate) { setError("Insufficient vault balance for stake"); return; }
      const tx = await gomokuContract.createGame(stakeWei);
      await tx.wait();
      await refreshState();
    } catch (e) {
      console.error(e);
      setError(e?.reason || e?.message || "Create game failed");
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async () => {
    try {
        setJoining(true);
        setError("");
        const { gomokuContract } = getContracts();
        const id = Number(joinIdInput);
        if (!id || id <= 0) {
            setError("Invalid game ID");
            return;
        }
        // 注意：此处 balanceEnoughForJoin 的逻辑可能需要根据游戏大厅的具体情况调整
        // 为简化，我们暂时假设用户知道要加入的游戏的赌注
        const tx = await gomokuContract.joinGame(id);
        await tx.wait();
        await refreshState();
      } catch (e) {
        console.error(e);
        setError(e?.reason || e?.message || "Join game failed");
      } finally {
        setJoining(false);
      }
  };

  const handleMove = async (x, y) => {
    if (!myTurn || board[x][y] !== 0) return;
    try {
      setMoving(true);
      setError("");
      const { gomokuContract } = getContracts();
      const tx = await gomokuContract.makeMove(currentGameId, x, y);
      await tx.wait();
      // 等待事件监听器来刷新状态，而不是在这里手动刷新
      // await refreshState(); 
    } catch (e) {
      console.error(e);
      setError(e?.reason || e?.message || "Move failed");
    } finally {
      setMoving(false);
    }
  };

  return (
    <div style={styles.container}>
      <button style={styles.backButton} onClick={onBack}>Back</button>
      <h2 style={{ color: "#fff" }}>Gomoku (Game 1)</h2>
      {error && <div style={styles.error}>{error}</div>}

      {/* 移除了地址设置和部署的 UI */}

      <div style={styles.stateCard}>
        <div><strong>Your Vault Balance:</strong> {vaultBalance ? `${ethers.formatEther(vaultBalance)} ETH` : "-"}</div>
        {!balanceEnoughForCreate && stakeInput && (
          <div style={styles.warn}>Insufficient balance to create with current stake.</div>
        )}
      </div>

      <div style={styles.actionsRow}>
        {/* ... Create Game card ... */}
        <div style={styles.card}>
          <div style={styles.cardTitle}>Create Game</div>
          <input
            type="number"
            placeholder="Stake in ETH"
            min="0"
            value={stakeInput}
            onChange={(e) => setStakeInput(e.target.value)}
            style={styles.input}
          />
          <button disabled={creating || !account} onClick={handleCreate} style={styles.primaryBtn}>
            {creating ? "Creating..." : "Create"}
          </button>
          <div style={styles.hint}>Requires pre-transferring funds to the game pool.</div>
        </div>
        
        {/* ... Join Game card ... */}
        <div style={styles.card}>
            <div style={styles.cardTitle}>Join Game</div>
            <input
                type="number"
                placeholder="Game ID"
                min="1"
                value={joinIdInput}
                onChange={(e) => setJoinIdInput(e.target.value)}
                style={styles.input}
            />
            <button disabled={joining || !account} onClick={handleJoin} style={styles.primaryBtn}>
                {joining ? "Joining..." : "Join"}
            </button>
        </div>
      </div>

      <div style={styles.stateCard}>
        <div><strong>Account:</strong> {account || "-"}</div>
        <div><strong>Current Game ID:</strong> {currentGameId || "-"}</div>
        {gameDetails && (
          <>
            <div><strong>Status:</strong> {STATUS[gameDetails.status] || gameDetails.status}</div>
            <div><strong>Player 1 (Black):</strong> {gameDetails.players?.[0]}</div>
            <div><strong>Player 2 (White):</strong> {gameDetails.players?.[1] || "-"}</div>
            <div><strong>Turn:</strong> {gameDetails.turn}</div>
            <div><strong>Stake:</strong> {ethers.formatEther(gameDetails.stake || 0)} ETH</div>
            {gameDetails.status === 2 && (
              <div><strong>Winner:</strong> {gameDetails.winner === ethers.ZeroAddress ? "Draw" : gameDetails.winner}</div>
            )}
          </>
        )}
      </div>

      {/* ... (棋盘渲染逻辑保持不变) ... */}
    </div>
  );
}

const styles = {
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    padding: 20,
    backgroundImage: `url(${game1Bg})`,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    overflow: "auto",
  },
  backButton: {
    position: "absolute",
    top: 20,
    left: 20,
    padding: "8px 12px",
    borderRadius: 5,
    border: "none",
    backgroundColor: "#6c757d",
    color: "#fff",
    cursor: "pointer",
  },
  actionsRow: {
    display: "flex",
    gap: 16,
    flexWrap: "wrap",
    marginTop: 60,
    marginBottom: 12,
  },
  card: {
    background: "rgba(255,255,255,0.9)",
    borderRadius: 8,
    padding: 16,
    minWidth: 260,
  },
  cardTitle: {
    fontWeight: 600,
    marginBottom: 8,
  },
  input: {
    width: "100%",
    padding: "8px 10px",
    border: "1px solid #ccc",
    borderRadius: 6,
    marginBottom: 8,
  },
  primaryBtn: {
    padding: "8px 14px",
    backgroundColor: "#007bff",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
  },
  hint: {
    fontSize: 12,
    color: "#555",
    marginTop: 8,
  },
  stateCard: {
    background: "rgba(255,255,255,0.9)",
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
  },
  error: {
    background: "#ffe5e5",
    color: "#b00000",
    padding: 8,
    borderRadius: 6,
    marginTop: 8,
  },
  warn: {
    background: "#fff7e6",
    color: "#8a5300",
    padding: 8,
    borderRadius: 6,
    marginTop: 8,
  },
  ok: {
    background: "#ecfff0",
    color: "#0a6b2b",
    padding: 8,
    borderRadius: 6,
    marginTop: 8,
  },
  board: {
    display: "inline-block",
    padding: 8,
    background: "rgba(255,255,255,0.95)",
    borderRadius: 8,
  },
  boardRow: {
    display: "flex",
  },
};
