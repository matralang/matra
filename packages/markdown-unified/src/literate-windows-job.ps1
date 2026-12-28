param(
  [Parameter(Mandatory = $true)][UInt64]$MemoryBytes,
  [Parameter(Mandatory = $true)][string]$Executable,
  [Parameter(Mandatory = $true)][string]$ArgumentsBase64
)

$ErrorActionPreference = "Stop"
$source = @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class MatraWindowsJob
{
    const uint CreateSuspended = 0x00000004;
    const uint StartfUseStdHandles = 0x00000100;
    const uint JobObjectLimitProcessMemory = 0x00000100;
    const uint JobObjectLimitKillOnJobClose = 0x00002000;
    const int JobObjectAssociateCompletionPortInformation = 7;
    const int JobObjectExtendedLimitInformation = 9;
    const uint JobObjectMessageProcessMemoryLimit = 9;
    const uint WaitObject0 = 0;
    const uint WaitTimeout = 258;
    const uint Infinite = 0xFFFFFFFF;

    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimitInformation
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct IoCounters
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimitInformation
    {
        public BasicLimitInformation BasicLimitInformation;
        public IoCounters IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct AssociateCompletionPort
    {
        public IntPtr CompletionKey;
        public IntPtr CompletionPort;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct StartupInfo
    {
        public uint cb;
        public IntPtr lpReserved;
        public IntPtr lpDesktop;
        public IntPtr lpTitle;
        public uint dwX;
        public uint dwY;
        public uint dwXSize;
        public uint dwYSize;
        public uint dwXCountChars;
        public uint dwYCountChars;
        public uint dwFillAttribute;
        public uint dwFlags;
        public ushort wShowWindow;
        public ushort cbReserved2;
        public IntPtr lpReserved2;
        public IntPtr hStdInput;
        public IntPtr hStdOutput;
        public IntPtr hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInformation
    {
        public IntPtr hProcess;
        public IntPtr hThread;
        public uint dwProcessId;
        public uint dwThreadId;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(
        IntPtr job,
        int informationClass,
        ref ExtendedLimitInformation information,
        uint informationLength
    );

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(
        IntPtr job,
        int informationClass,
        ref AssociateCompletionPort information,
        uint informationLength
    );

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr CreateIoCompletionPort(
        IntPtr file,
        IntPtr existingPort,
        IntPtr completionKey,
        uint concurrentThreads
    );

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetQueuedCompletionStatus(
        IntPtr port,
        out uint bytesTransferred,
        out UIntPtr completionKey,
        out IntPtr overlapped,
        uint milliseconds
    );

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(
        string applicationName,
        StringBuilder commandLine,
        IntPtr processAttributes,
        IntPtr threadAttributes,
        bool inheritHandles,
        uint creationFlags,
        IntPtr environment,
        string currentDirectory,
        ref StartupInfo startup,
        out ProcessInformation processInformation
    );

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint ResumeThread(IntPtr thread);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateJobObject(IntPtr job, uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateProcess(IntPtr process, uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool QueryInformationJobObject(
        IntPtr job,
        int informationClass,
        ref ExtendedLimitInformation information,
        uint informationLength,
        IntPtr returnedLength
    );

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr GetStdHandle(int standardHandle);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);

    static void Check(bool success, string operation)
    {
        if (!success) throw new Win32Exception(Marshal.GetLastWin32Error(), operation);
    }

    static string Quote(string value)
    {
        var result = new StringBuilder("\"");
        var slashes = 0;
        foreach (var character in value)
        {
            if (character == '\\')
            {
                slashes++;
                continue;
            }
            if (character == '"')
            {
                result.Append('\\', slashes * 2 + 1);
                result.Append('"');
                slashes = 0;
                continue;
            }
            result.Append('\\', slashes);
            slashes = 0;
            result.Append(character);
        }
        result.Append('\\', slashes * 2);
        result.Append('"');
        return result.ToString();
    }

    static bool HasMemoryLimitNotification(IntPtr port)
    {
        var found = false;
        while (true)
        {
            uint message;
            UIntPtr key;
            IntPtr overlapped;
            if (!GetQueuedCompletionStatus(port, out message, out key, out overlapped, 0))
            {
                var error = Marshal.GetLastWin32Error();
                if (error == (int)WaitTimeout) return found;
                throw new Win32Exception(error, "Read Job Object completion notification");
            }
            if (message == JobObjectMessageProcessMemoryLimit) found = true;
        }
    }

    public static int RunBase64(string executable, string encodedArguments, ulong memoryBytes)
    {
        var decoded = Encoding.UTF8.GetString(Convert.FromBase64String(encodedArguments));
        var arguments = decoded.Split(new[] { '\0' }, StringSplitOptions.None);
        return Run(executable, arguments, memoryBytes);
    }

    public static int Run(string executable, string[] arguments, ulong memoryBytes)
    {
        if (!Environment.Is64BitProcess) throw new InvalidOperationException("64-bit PowerShell is required");

        var job = CreateJobObjectW(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Create Job Object");
        var port = IntPtr.Zero;
        var process = new ProcessInformation();
        try
        {
            port = CreateIoCompletionPort(new IntPtr(-1), IntPtr.Zero, IntPtr.Zero, 1);
            if (port == IntPtr.Zero)
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Create Job Object completion port");

            var association = new AssociateCompletionPort();
            association.CompletionKey = new IntPtr(1);
            association.CompletionPort = port;
            Check(
                SetInformationJobObject(
                    job,
                    JobObjectAssociateCompletionPortInformation,
                    ref association,
                    (uint)Marshal.SizeOf(typeof(AssociateCompletionPort))
                ),
                "Associate Job Object completion port"
            );

            var limits = new ExtendedLimitInformation();
            limits.BasicLimitInformation.LimitFlags =
                JobObjectLimitProcessMemory | JobObjectLimitKillOnJobClose;
            limits.ProcessMemoryLimit = new UIntPtr(memoryBytes);
            Check(
                SetInformationJobObject(
                    job,
                    JobObjectExtendedLimitInformation,
                    ref limits,
                    (uint)Marshal.SizeOf(typeof(ExtendedLimitInformation))
                ),
                "Set Job Object process memory limit"
            );

            var command = new StringBuilder(Quote(executable));
            foreach (var argument in arguments) command.Append(" ").Append(Quote(argument));
            var startup = new StartupInfo();
            startup.cb = (uint)Marshal.SizeOf(typeof(StartupInfo));
            startup.dwFlags = StartfUseStdHandles;
            startup.hStdInput = GetStdHandle(-10);
            startup.hStdOutput = GetStdHandle(-11);
            startup.hStdError = GetStdHandle(-12);

            Check(
                CreateProcessW(
                    executable,
                    command,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    true,
                    CreateSuspended,
                    IntPtr.Zero,
                    null,
                    ref startup,
                    out process
                ),
                "Create suspended Node.js process"
            );
            Check(AssignProcessToJobObject(job, process.hProcess), "Assign Node.js process to Job Object");
            if (ResumeThread(process.hThread) == Infinite)
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Resume Node.js process");

            var exceeded = false;
            while (true)
            {
                exceeded |= HasMemoryLimitNotification(port);
                var wait = WaitForSingleObject(process.hProcess, 10);
                if (wait == WaitObject0) break;
                if (wait != WaitTimeout)
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Wait for Node.js process");
                if (exceeded)
                {
                    Check(TerminateJobObject(job, 125), "Terminate memory-limited Job Object");
                    WaitForSingleObject(process.hProcess, Infinite);
                    break;
                }
            }
            exceeded |= HasMemoryLimitNotification(port);
            Check(
                QueryInformationJobObject(
                    job,
                    JobObjectExtendedLimitInformation,
                    ref limits,
                    (uint)Marshal.SizeOf(typeof(ExtendedLimitInformation)),
                    IntPtr.Zero
                ),
                "Read Job Object memory usage"
            );
            exceeded |= limits.PeakProcessMemoryUsed.ToUInt64() > memoryBytes;
            if (exceeded)
            {
                Console.Error.WriteLine("MATRA_JOB_MEMORY_LIMIT");
                return 125;
            }

            uint exitCode;
            Check(GetExitCodeProcess(process.hProcess, out exitCode), "Read Node.js exit code");
            return unchecked((int)exitCode);
        }
        catch
        {
            if (process.hProcess != IntPtr.Zero)
            {
                TerminateProcess(process.hProcess, 1);
                WaitForSingleObject(process.hProcess, Infinite);
            }
            throw;
        }
        finally
        {
            if (process.hThread != IntPtr.Zero) CloseHandle(process.hThread);
            if (process.hProcess != IntPtr.Zero) CloseHandle(process.hProcess);
            if (port != IntPtr.Zero) CloseHandle(port);
            CloseHandle(job);
        }
    }
}
'@

try {
  Add-Type -TypeDefinition $source -Language CSharp -ErrorAction Stop | Out-Null
  $exitCode = [MatraWindowsJob]::RunBase64($Executable, $ArgumentsBase64, $MemoryBytes)
  exit $exitCode
} catch {
  [Console]::Error.WriteLine("MATRA_JOB_SETUP_FAILED: " + $_.Exception.Message)
  exit 124
}
